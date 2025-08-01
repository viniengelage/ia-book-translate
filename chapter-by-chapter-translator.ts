#!/usr/bin/env bun

/**
 * Tradutor capítulo por capítulo - preserva estrutura EPUB original
 * Cada capítulo é traduzido e salvo individualmente
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { parse as parseHTML } from 'node-html-parser';
import { generateText } from 'ai';
import { google } from '@ai-sdk/google';
import 'dotenv/config';

interface Chapter {
  title: string;
  htmlContent: string;
  plainText: string;
  index: number;
}

interface ChapterTranslation {
  index: number;
  title: string;
  originalContent: string;
  translatedContent: string;
  originalTitle: string;
  translatedTitle: string;
  wordCount: number;
  translatedAt: string;
  translationStats: {
    originalWords: number;
    translatedWords: number;
    charactersOriginal: number;
    charactersTranslated: number;
  };
}

interface TranslationProgress {
  totalChapters: number;
  translatedChapters: number;
  currentChapter: number;
  startedAt: string;
  lastUpdateAt: string;
  estimatedTimeRemaining: string;
  chaptersCompleted: string[];
  errors: Array<{
    chapterId: string;
    error: string;
    timestamp: string;
  }>;
}

class ChapterByChapterTranslator {
  private model = google('gemini-1.5-flash-latest');
  private progressFile = 'translation-progress.json';
  private translationsDir = 'translations';
  private delay = parseInt(process.env.DELAY_BETWEEN_REQUESTS || '3000');

  constructor() {
    // Criar diretório de traduções se não existir
    if (!existsSync(this.translationsDir)) {
      mkdirSync(this.translationsDir);
    }
  }

  private loadProgress(): TranslationProgress {
    if (!existsSync(this.progressFile)) {
      return {
        totalChapters: 0,
        translatedChapters: 0,
        currentChapter: 0,
        startedAt: new Date().toISOString(),
        lastUpdateAt: new Date().toISOString(),
        estimatedTimeRemaining: 'Calculando...',
        chaptersCompleted: [],
        errors: []
      };
    }
    return JSON.parse(readFileSync(this.progressFile, 'utf-8'));
  }

  private saveProgress(progress: TranslationProgress) {
    progress.lastUpdateAt = new Date().toISOString();
    writeFileSync(this.progressFile, JSON.stringify(progress, null, 2));
  }

  private saveChapterTranslation(translation: ChapterTranslation) {
    const filename = `chapter-${translation.order.toString().padStart(3, '0')}-${translation.id}.json`;
    const filepath = join(this.translationsDir, filename);
    writeFileSync(filepath, JSON.stringify(translation, null, 2));
    
    console.log(`💾 Capítulo salvo: ${filepath}`);
  }

  private estimateTimeRemaining(progress: TranslationProgress, avgTimePerChapter: number): string {
    const remaining = progress.totalChapters - progress.translatedChapters;
    const timeMs = remaining * avgTimePerChapter;
    
    const hours = Math.floor(timeMs / (1000 * 60 * 60));
    const minutes = Math.floor((timeMs % (1000 * 60 * 60)) / (1000 * 60));
    
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  }

  private async translateChapterContent(content: string, chapterTitle: string): Promise<string> {
    const prompt = `Você é um tradutor literário especializado em ficção. 

Traduza o seguinte capítulo de livro do inglês para o português brasileiro, mantendo:

1. **Formatação HTML**: Preserve todas as tags HTML exatamente como estão
2. **Estilo literário**: Mantenha o tom, atmosfera e estilo do autor
3. **Diálogos**: Traduza diálogos de forma natural e fluente
4. **Terminologia**: Use termos adequados ao contexto (policial, suspense, etc.)
5. **Nomes próprios**: Mantenha nomes de pessoas e lugares em inglês
6. **Formatação especial**: Preserve itálicos, negritos, quebras de linha

Título do capítulo: "${chapterTitle}"

Conteúdo:
${content}

Responda APENAS com o conteúdo traduzido, mantendo toda a formatação HTML original.`;

    const result = await generateText({
      model: this.model,
      prompt,
    });

    return result.text;
  }

  private async translateTitle(title: string): Promise<string> {
    // Se o título for apenas um número ou muito simples, não traduzir
    if (/^(Chapter\s+)?\d+$/.test(title.trim())) {
      return title.replace(/Chapter\s+/i, 'Capítulo ');
    }

    const prompt = `Traduza este título de capítulo do inglês para o português brasileiro, mantendo o impacto e estilo literário:

"${title}"

Responda APENAS com o título traduzido.`;

    const result = await generateText({
      model: this.model,
      prompt,
    });

    return result.text.trim().replace(/["""]/g, '');
  }

  private extractChapterTitle(content: string): string {
    const doc = parseHTML(content);
    
    // Buscar por diferentes tags de título
    const titleSelectors = ['h1', 'h2', '.chapter-title', '.title'];
    
    for (const selector of titleSelectors) {
      const titleElement = doc.querySelector(selector);
      if (titleElement) {
        return titleElement.textContent.trim();
      }
    }
    
    // Se não encontrar, extrair da primeira linha significativa
    const textContent = doc.textContent.trim();
    const lines = textContent.split('\n');
    const firstLine = lines[0]?.trim() || '';
    
    if (firstLine.length > 0 && firstLine.length < 100) {
      return firstLine;
    }
    
    return 'Capítulo sem título';
  }

  private countWords(text: string): number {
    return text.trim().split(/\s+/).filter(word => word.length > 0).length;
  }

  async translateBook() {
    console.log('📚 TRADUTOR CAPÍTULO POR CAPÍTULO');
    console.log('==================================\n');

    // Carregar estrutura do EPUB
    if (!existsSync('epub-complete-structure.json')) {
      console.log('❌ Arquivo epub-complete-structure.json não encontrado!');
      console.log('💡 Execute primeiro: bun run epub-extractor.ts');
      return;
    }

    const epubData = JSON.parse(readFileSync('epub-complete-structure.json', 'utf-8'));
    const chapters: Chapter[] = epubData.chapters || [];

    if (chapters.length === 0) {
      console.log('❌ Nenhum capítulo encontrado na estrutura!');
      return;
    }

    // Carregar progresso
    let progress = this.loadProgress();
    progress.totalChapters = chapters.length;

    console.log(`📖 Livro: "${epubData.metadata?.title || 'Desconhecido'}"`);
    console.log(`📝 Autor: ${epubData.metadata?.creator || 'Desconhecido'}`);
    console.log(`📊 Total de capítulos: ${chapters.length}`);
    console.log(`🌍 Traduzindo: ${progress.translatedChapters}/${progress.totalChapters} capítulos\n`);

    const startTime = Date.now();
    let chapterTimes: number[] = [];

    // Traduzir capítulos que ainda não foram traduzidos
    for (let i = progress.currentChapter; i < chapters.length; i++) {
      const chapter = chapters[i];
      if (!chapter) continue; // Verificação de segurança
      
      const chapterStartTime = Date.now();
      
      progress.currentChapter = i;
      
      // Verificar se já foi traduzido
      const filename = `chapter-${chapter.order.toString().padStart(3, '0')}-${chapter.id}.json`;
      const filepath = join(this.translationsDir, filename);
      
      if (existsSync(filepath)) {
        console.log(`⏭️  Capítulo ${chapter.order} já traduzido: ${chapter.title || chapter.id}`);
        progress.translatedChapters++;
        progress.chaptersCompleted.push(chapter.id);
        continue;
      }

      try {
        console.log(`\n🔄 Traduzindo capítulo ${chapter.order}/${chapters.length}`);
        console.log(`📖 ID: ${chapter.id}`);
        
        // Extrair título do conteúdo
        const originalTitle = this.extractChapterTitle(chapter.htmlContent);
        console.log(`📝 Título: "${originalTitle}"`);
        console.log(`📊 Palavras: ${chapter.wordCount || this.countWords(chapter.htmlContent)}`);

        // Traduzir título
        console.log(`🔤 Traduzindo título...`);
        const translatedTitle = await this.translateTitle(originalTitle);
        console.log(`✅ Título traduzido: "${translatedTitle}"`);

        // Aguardar antes da próxima requisição
        await new Promise(resolve => setTimeout(resolve, 1000));

        // Traduzir conteúdo
        console.log(`📄 Traduzindo conteúdo...`);
        const translatedContent = await this.translateChapterContent(chapter.htmlContent, originalTitle);

        // Criar objeto de tradução
        const translation: ChapterTranslation = {
          id: chapter.id,
          title: chapter.title,
          href: chapter.href,
          originalContent: chapter.htmlContent,
          translatedContent,
          originalTitle,
          translatedTitle,
          order: chapter.order,
          wordCount: chapter.wordCount || this.countWords(chapter.htmlContent),
          translatedAt: new Date().toISOString(),
          translationStats: {
            originalWords: this.countWords(chapter.htmlContent),
            translatedWords: this.countWords(translatedContent),
            charactersOriginal: chapter.htmlContent.length,
            charactersTranslated: translatedContent.length
          }
        };

        // Salvar tradução
        this.saveChapterTranslation(translation);

        // Atualizar progresso
        progress.translatedChapters++;
        progress.chaptersCompleted.push(chapter.id);

        // Calcular tempo estimado
        const chapterTime = Date.now() - chapterStartTime;
        chapterTimes.push(chapterTime);
        const avgTime = chapterTimes.reduce((a, b) => a + b, 0) / chapterTimes.length;
        progress.estimatedTimeRemaining = this.estimateTimeRemaining(progress, avgTime);

        this.saveProgress(progress);

        console.log(`✅ Capítulo ${chapter.order} traduzido em ${Math.round(chapterTime / 1000)}s`);
        console.log(`📊 Progresso: ${progress.translatedChapters}/${progress.totalChapters} (${Math.round(progress.translatedChapters / progress.totalChapters * 100)}%)`);
        console.log(`⏱️  Tempo estimado restante: ${progress.estimatedTimeRemaining}`);

        // Delay entre capítulos
        if (i < chapters.length - 1) {
          console.log(`⏳ Aguardando ${this.delay/1000}s antes do próximo capítulo...`);
          await new Promise(resolve => setTimeout(resolve, this.delay));
        }

      } catch (error) {
        console.error(`❌ Erro ao traduzir capítulo ${chapter.order}:`, error);
        
        progress.errors.push({
          chapterId: chapter.id,
          error: error instanceof Error ? error.message : String(error),
          timestamp: new Date().toISOString()
        });
        
        this.saveProgress(progress);
        
        console.log(`⏭️  Continuando para o próximo capítulo...`);
        await new Promise(resolve => setTimeout(resolve, 5000));
      }
    }

    const totalTime = Date.now() - startTime;
    
    console.log('\n🎉 TRADUÇÃO CONCLUÍDA!');
    console.log('=====================');
    console.log(`📚 Capítulos traduzidos: ${progress.translatedChapters}/${progress.totalChapters}`);
    console.log(`⏱️  Tempo total: ${Math.round(totalTime / 1000 / 60)}m`);
    console.log(`📁 Traduções salvas em: ./${this.translationsDir}/`);
    
    if (progress.errors.length > 0) {
      console.log(`⚠️  Erros encontrados: ${progress.errors.length}`);
      console.log('💡 Verifique translation-progress.json para detalhes');
    }
  }
}

// Executar se chamado diretamente
if (import.meta.main) {
  const translator = new ChapterByChapterTranslator();
  translator.translateBook().catch(console.error);
}
