#!/usr/bin/env bun

/**
 * Ultra-slow translator para contornar limites de quota
 * - Usa Gemini 2.0 Flash Experimental (gratuito)
 * - Delay muito longo entre requests
 * - Processamento em lotes menores
 * - Verificação de quota antes de cada request
 */

import { google } from '@ai-sdk/google';
import { generateText } from 'ai';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';

interface TranslationProgress {
  totalChapters: number;
  translatedChapters: number;
  currentChapter: number;
  lastTranslated: string;
  errors: string[];
  startTime: string;
  quotaErrors: number;
}

async function loadProgress(): Promise<TranslationProgress> {
  if (existsSync('translation-progress.json')) {
    return JSON.parse(readFileSync('translation-progress.json', 'utf-8'));
  }
  
  return {
    totalChapters: 0,
    translatedChapters: 0,
    currentChapter: 0,
    lastTranslated: '',
    errors: [],
    startTime: new Date().toISOString(),
    quotaErrors: 0
  };
}

async function saveProgress(progress: TranslationProgress) {
  writeFileSync('translation-progress.json', JSON.stringify(progress, null, 2));
}

async function waitWithProgress(seconds: number, reason: string) {
  console.log(`⏰ Aguardando ${seconds}s - ${reason}`);
  for (let i = seconds; i > 0; i--) {
    process.stdout.write(`\r⏳ ${i}s restantes...`);
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  console.log('\r✅ Aguarde concluído!           ');
}

async function translateWithRetry(htmlContent: string, retries = 3): Promise<string> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      console.log(`🔄 Tentativa ${attempt}/${retries}`);
      
      const result = await generateText({
        model: google('gemini-2.0-flash-exp'), // Modelo gratuito experimental
        prompt: `Traduza este conteúdo HTML do inglês para o português brasileiro, mantendo toda a formatação HTML intacta:

${htmlContent}

IMPORTANTE:
- Mantenha todas as tags HTML exatamente como estão
- Traduza apenas o texto, nunca as tags ou atributos
- Preserve quebras de linha e formatação
- Use português brasileiro natural e fluente`,
      });

      return result.text;

    } catch (error: any) {
      console.log(`❌ Erro na tentativa ${attempt}:`, error.message);
      
      if (error.message?.includes('429') || error.message?.includes('quota')) {
        console.log('🚨 QUOTA EXCEEDED - Aguardando 10 minutos...');
        await waitWithProgress(600, 'Quota exceeded - aguardando reset');
        continue;
      }
      
      if (attempt === retries) {
        throw error;
      }
      
      // Aguardar mais tempo entre tentativas
      await waitWithProgress(30, `Erro detectado - tentativa ${attempt + 1}`);
    }
  }
  
  throw new Error('Falha após todas as tentativas');
}

async function main() {
  console.log('� ULTRA-SLOW EPUB TRANSLATOR - GEMINI 2.0 FLASH EXP');
  console.log('===================================================');
  console.log('✨ Usando modelo experimental gratuito do Google');
  console.log('🐌 Modo ultra-conservador para contornar limites de quota\n');

  // Carregar estrutura do EPUB
  if (!existsSync('epub-complete-structure.json')) {
    console.log('❌ Arquivo epub-complete-structure.json não encontrado!');
    console.log('💡 Execute primeiro: bun run main.ts extract');
    return;
  }

  const epubStructure = JSON.parse(readFileSync('epub-complete-structure.json', 'utf-8'));
  const chapters = epubStructure.chapters;

  // Criar pasta de traduções
  if (!existsSync('translations')) {
    mkdirSync('translations');
  }

  // Carregar progresso
  let progress = await loadProgress();
  progress.totalChapters = chapters.length;

  console.log(`📚 Total de capítulos: ${chapters.length}`);
  console.log(`📖 Capítulos já traduzidos: ${progress.translatedChapters}`);
  console.log(`🚨 Erros de quota anteriores: ${progress.quotaErrors}\n`);

  // Começar do último capítulo não traduzido
  for (let i = progress.currentChapter; i < chapters.length; i++) {
    const chapter = chapters[i];
    const outputFile = `translations/${chapter.id}.json`;

    // Pular se já foi traduzido
    if (existsSync(outputFile)) {
      console.log(`⏭️  Capítulo ${i + 1}/${chapters.length} já traduzido: ${chapter.title}`);
      continue;
    }

    console.log(`\n🌍 Traduzindo capítulo ${i + 1}/${chapters.length}`);
    console.log(`📖 Título: ${chapter.title}`);
    console.log(`📄 Tamanho: ${chapter.htmlContent.length} caracteres`);

    try {
      // Aguardar MUITO tempo entre requests (2 minutos)
      if (i > progress.currentChapter) {
        await waitWithProgress(120, 'Rate limiting ultra-conservador');
      }

      const translatedContent = await translateWithRetry(chapter.htmlContent);

      const translatedChapter = {
        ...chapter,
        htmlContent: translatedContent,
        translatedAt: new Date().toISOString(),
        originalLength: chapter.htmlContent.length,
        translatedLength: translatedContent.length
      };

      writeFileSync(outputFile, JSON.stringify(translatedChapter, null, 2));

      progress.currentChapter = i + 1;
      progress.translatedChapters++;
      progress.lastTranslated = chapter.id;
      await saveProgress(progress);

      console.log(`✅ Capítulo traduzido: ${chapter.id}`);
      console.log(`📊 Progresso: ${progress.translatedChapters}/${chapters.length} (${Math.round(progress.translatedChapters / chapters.length * 100)}%)`);

    } catch (error: any) {
      console.log(`❌ Erro ao traduzir capítulo ${chapter.id}:`, error.message);
      
      if (error.message?.includes('429') || error.message?.includes('quota')) {
        progress.quotaErrors++;
        await saveProgress(progress);
        console.log('🚨 QUOTA EXCEEDED - Parando execução');
        console.log('💡 Execute novamente em algumas horas ou configure billing');
        break;
      }
      
      progress.errors.push(`${chapter.id}: ${error.message}`);
      await saveProgress(progress);
    }
  }

  console.log('\n🎉 Tradução concluída (ou pausada)!');
  console.log(`📊 Final: ${progress.translatedChapters}/${chapters.length} capítulos traduzidos`);
  
  if (progress.quotaErrors > 0) {
    console.log('\n🚨 AÇÕES NECESSÁRIAS:');
    console.log('1. Aguarde algumas horas para reset da quota');
    console.log('2. Ou configure billing no Google AI Studio');
    console.log('3. Execute novamente: bun run ultra-slow-translator.ts');
  }
}

if (import.meta.main) {
  main().catch(console.error);
}
