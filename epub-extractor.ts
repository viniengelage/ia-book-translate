import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { parse } from 'node-html-parser';
import JSZip from 'jszip';
import path from 'path';

interface Chapter {
  title: string;
  htmlContent: string;
  plainText: string;
  index: number;
  id: string;
  href: string;
  mediaType: string;
}

interface EpubImage {
  id: string;
  href: string;
  mediaType: string;
  data: string; // base64
}

interface EpubStylesheet {
  id: string;
  href: string;
  content: string;
}

interface EpubMetadata {
  title?: string;
  creator?: string;
  language?: string;
  identifier?: string;
  publisher?: string;
  date?: string;
  description?: string;
  subject?: string;
  rights?: string;
  coverImage?: string;
  [key: string]: any;
}

interface EpubStructure {
  metadata: EpubMetadata;
  chapters: Chapter[];
  images: EpubImage[];
  stylesheets: EpubStylesheet[];
  spine: string[];
  manifest: { [id: string]: { href: string; mediaType: string } };
  toc: any[];
  containerPath: string;
  opfPath: string;
  opfContent: string;
  containerContent: string;
}

class AdvancedEpubExtractor {
  private zip: JSZip | null = null;
  private structure: EpubStructure = {
    metadata: {},
    chapters: [],
    images: [],
    stylesheets: [],
    spine: [],
    manifest: {},
    toc: [],
    containerPath: '',
    opfPath: '',
    opfContent: '',
    containerContent: ''
  };

  async loadEpub(filePath: string): Promise<void> {
    console.log(`📖 Carregando EPUB: ${filePath}`);
    
    if (!existsSync(filePath)) {
      throw new Error(`Arquivo não encontrado: ${filePath}`);
    }

    const data = await readFile(filePath);
    this.zip = await JSZip.loadAsync(data);
    
    console.log('✅ Arquivo EPUB carregado com sucesso');
  }

  async parseContainer(): Promise<void> {
    if (!this.zip) throw new Error('EPUB não carregado');

    // Procura pelo arquivo container.xml
    const containerFile = this.zip.file('META-INF/container.xml');
    if (!containerFile) {
      throw new Error('Arquivo container.xml não encontrado');
    }

    this.structure.containerContent = await containerFile.async('text');
    const containerDoc = parse(this.structure.containerContent);
    
    // Encontra o caminho do arquivo OPF
    const rootfileElement = containerDoc.querySelector('rootfile');
    if (!rootfileElement) {
      throw new Error('Elemento rootfile não encontrado');
    }

    const opfPath = rootfileElement.getAttribute('full-path');
    if (!opfPath) {
      throw new Error('Caminho OPF não encontrado');
    }

    this.structure.containerPath = 'META-INF/container.xml';
    this.structure.opfPath = opfPath;

    console.log(`📁 Container analisado, OPF encontrado em: ${opfPath}`);
  }

  async parseMetadata(): Promise<EpubMetadata> {
    if (!this.zip) throw new Error('EPUB não carregado');

    // Lê o arquivo OPF para extrair metadados
    const opfFile = this.zip.file(this.structure.opfPath);
    if (!opfFile) {
      throw new Error(`Arquivo OPF não encontrado: ${this.structure.opfPath}`);
    }

    this.structure.opfContent = await opfFile.async('text');
    const opfDoc = parse(this.structure.opfContent);

    // Extrai metadados completos
    const metadataSection = opfDoc.querySelector('metadata');
    if (metadataSection) {
      const metadataElements = metadataSection.querySelectorAll('*');
      metadataElements.forEach(element => {
        const tagName = element.tagName.toLowerCase().replace('dc:', '');
        const text = element.text.trim();
        const id = element.getAttribute('id');
        const property = element.getAttribute('property');
        
        if (text) {
          if (property) {
            this.structure.metadata[property] = text;
          } else {
            this.structure.metadata[tagName] = text;
          }
          
          if (id) {
            this.structure.metadata[`${tagName}_id`] = id;
          }
        }
      });
    }

    // Metadados básicos com fallbacks
    this.structure.metadata.title = this.structure.metadata.title || 'Título não encontrado';
    this.structure.metadata.creator = this.structure.metadata.creator || 'Autor não encontrado';
    this.structure.metadata.language = this.structure.metadata.language || 'en';
    this.structure.metadata.identifier = this.structure.metadata.identifier || 'ID não encontrado';

    console.log('📋 Metadados extraídos:', this.structure.metadata);
    return this.structure.metadata;
  }

  async extractManifestAndSpine(): Promise<void> {
    const opfDoc = parse(this.structure.opfContent);

    // Extrai manifest
    const manifestItems = opfDoc.querySelectorAll('manifest item');
    manifestItems.forEach(item => {
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      const mediaType = item.getAttribute('media-type');
      
      if (id && href && mediaType) {
        this.structure.manifest[id] = { href, mediaType };
      }
    });

    // Extrai spine (ordem dos capítulos)
    const spineItems = opfDoc.querySelectorAll('spine itemref');
    this.structure.spine = Array.from(spineItems).map(item => 
      item.getAttribute('idref')!
    ).filter(Boolean);

    // Identifica capa
    const coverMeta = opfDoc.querySelector('meta[name="cover"]');
    if (coverMeta) {
      const coverImageId = coverMeta.getAttribute('content');
      if (coverImageId && this.structure.manifest[coverImageId]) {
        this.structure.metadata.coverImage = coverImageId;
      }
    }

    console.log(`📊 Manifest: ${Object.keys(this.structure.manifest).length} itens`);
    console.log(`📖 Spine: ${this.structure.spine.length} capítulos ordenados`);
  }

  async extractImages(): Promise<void> {
    const opfDir = path.dirname(this.structure.opfPath);
    
    for (const [id, manifestItem] of Object.entries(this.structure.manifest)) {
      const { href, mediaType } = manifestItem;
      
      if (!mediaType.startsWith('image/')) continue;

      const file = await this.findFile(href, opfDir);
      if (!file) {
        console.warn(`⚠️  Imagem não encontrada: ${href}`);
        continue;
      }

      try {
        const imageData = await file.async('base64');
        this.structure.images.push({
          id,
          href,
          mediaType,
          data: imageData
        });
        console.log(`🖼️  Imagem extraída: ${href} (${(imageData.length * 0.75 / 1024).toFixed(1)} KB)`);
      } catch (error) {
        console.warn(`⚠️  Erro ao extrair imagem ${href}:`, error);
      }
    }
  }

  async extractStylesheets(): Promise<void> {
    const opfDir = path.dirname(this.structure.opfPath);
    
    for (const [id, manifestItem] of Object.entries(this.structure.manifest)) {
      const { href, mediaType } = manifestItem;
      
      if (mediaType !== 'text/css') continue;

      const file = await this.findFile(href, opfDir);
      if (!file) {
        console.warn(`⚠️  CSS não encontrado: ${href}`);
        continue;
      }

      try {
        const cssContent = await file.async('text');
        this.structure.stylesheets.push({
          id,
          href,
          content: cssContent
        });
        console.log(`🎨 CSS extraído: ${href} (${(cssContent.length / 1024).toFixed(1)} KB)`);
      } catch (error) {
        console.warn(`⚠️  Erro ao extrair CSS ${href}:`, error);
      }
    }
  }

  async extractChapters(): Promise<void> {
    const opfDir = path.dirname(this.structure.opfPath);
    
    for (let i = 0; i < this.structure.spine.length; i++) {
      const id = this.structure.spine[i];
      if (!id) continue;
      
      const manifestItem = this.structure.manifest[id];
      
      if (!manifestItem) {
        console.warn(`⚠️  Item do spine não encontrado no manifest: ${id}`);
        continue;
      }

      const { href, mediaType } = manifestItem;
      
      if (!['application/xhtml+xml', 'text/html'].includes(mediaType)) {
        console.log(`⏭️  Pulando item não-HTML: ${href} (${mediaType})`);
        continue;
      }

      const file = await this.findFile(href, opfDir);
      if (!file) {
        console.warn(`⚠️  Capítulo não encontrado: ${href}`);
        continue;
      }

      try {
        const htmlContent = await file.async('text');
        const doc = parse(htmlContent);

        // Extrai título
        let title = this.extractTitle(doc, href);

        // Extrai texto plano preservando estrutura
        const plainText = this.extractPlainText(doc);

        // Só adiciona se tiver conteúdo significativo
        if (plainText.length > 100) {
          this.structure.chapters.push({
            title: title.substring(0, 100),
            htmlContent: htmlContent,
            plainText: plainText,
            index: i + 1,
            id: id,
            href,
            mediaType
          });

          console.log(`📄 Capítulo ${i + 1}: "${title}" (${plainText.length} caracteres)`);
        } else {
          console.log(`⏭️  Pulando capítulo pequeno: ${href} (${plainText.length} caracteres)`);
        }
      } catch (error) {
        console.warn(`⚠️  Erro ao processar capítulo ${href}:`, error);
      }
    }
  }

  private async findFile(href: string, opfDir: string): Promise<any> {
    if (!this.zip) return null;

    const possiblePaths = [
      opfDir ? `${opfDir}/${href}` : href,
      href,
      `OEBPS/${href}`,
      `OPS/${href}`,
      `text/${href}`,
      `content/${href}`
    ];

    for (const testPath of possiblePaths) {
      const file = this.zip.file(testPath);
      if (file) return file;
    }

    return null;
  }

  private extractTitle(doc: any, href: string): string {
    // Tenta várias estratégias para extrair o título
    const titleSelectors = [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'title',
      '[class*="title"]', '[class*="chapter"]',
      '[class*="heading"]', '[id*="title"]'
    ];

    for (const selector of titleSelectors) {
      const element = doc.querySelector(selector);
      if (element && element.text.trim().length > 0 && element.text.trim().length < 100) {
        return element.text.trim();
      }
    }

    // Fallback: primeiro parágrafo curto ou nome do arquivo
    const firstP = doc.querySelector('p');
    if (firstP && firstP.text.trim().length < 50) {
      return firstP.text.trim();
    }

    return path.basename(href, path.extname(href));
  }

  private extractPlainText(doc: any): string {
    const body = doc.querySelector('body');
    if (!body) return '';

    // Clone para não alterar o original
    const bodyClone = parse(body.outerHTML);
    
    // Remove elementos indesejados
    bodyClone.querySelectorAll('script, style, nav, header, footer').forEach(el => el.remove());
    
    // Preserva estrutura de parágrafos e quebras
    const paragraphs = bodyClone.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, blockquote, li');
    
    if (paragraphs.length > 0) {
      return paragraphs
        .map(p => p.text.trim())
        .filter(text => text.length > 0)
        .join('\n\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    return bodyClone.text.replace(/\s+/g, ' ').trim();
  }

  async extractFullStructure(): Promise<EpubStructure> {
    console.log('🚀 Iniciando extração completa da estrutura...\n');

    await this.parseContainer();
    await this.parseMetadata();
    await this.extractManifestAndSpine();
    
    console.log('\n📸 Extraindo recursos...');
    await this.extractImages();
    await this.extractStylesheets();
    
    console.log('\n📚 Extraindo capítulos...');
    await this.extractChapters();

    console.log(`\n✅ Extração completa finalizada:`);
    console.log(`   📄 ${this.structure.chapters.length} capítulos`);
    console.log(`   🖼️  ${this.structure.images.length} imagens`);
    console.log(`   🎨 ${this.structure.stylesheets.length} arquivos CSS`);
    console.log(`   📝 ${this.structure.chapters.reduce((sum, ch) => sum + ch.plainText.split(' ').length, 0)} palavras aproximadas`);

    return this.structure;
  }

  async saveFullStructure(outputFile: string = './epub-structure.json'): Promise<void> {
    const structureToSave = {
      ...this.structure,
      extractedAt: new Date().toISOString(),
      originalFile: 'book.epub',
      statistics: {
        totalChapters: this.structure.chapters.length,
        totalImages: this.structure.images.length,
        totalStylesheets: this.structure.stylesheets.length,
        totalWords: this.structure.chapters.reduce((sum, ch) => sum + ch.plainText.split(' ').length, 0),
        totalCharacters: this.structure.chapters.reduce((sum, ch) => sum + ch.plainText.length, 0),
        averageChapterLength: Math.round(
          this.structure.chapters.reduce((sum, ch) => sum + ch.plainText.length, 0) / this.structure.chapters.length
        )
      }
    };

    await writeFile(outputFile, JSON.stringify(structureToSave, null, 2), 'utf-8');
    console.log(`💾 Estrutura completa salva em: ${outputFile}`);
    console.log(`📁 Tamanho do arquivo: ${((await readFile(outputFile)).length / 1024 / 1024).toFixed(2)} MB`);
    
    // Salva também uma versão resumida para visualização
    const summary = {
      metadata: this.structure.metadata,
      statistics: structureToSave.statistics,
      chapters: this.structure.chapters.map(ch => ({
        index: ch.index,
        title: ch.title,
        id: ch.id,
        href: ch.href,
        wordCount: ch.plainText.split(' ').length,
        charCount: ch.plainText.length,
        preview: ch.plainText.substring(0, 200) + (ch.plainText.length > 200 ? '...' : '')
      })),
      images: this.structure.images.map(img => ({
        id: img.id,
        href: img.href,
        mediaType: img.mediaType,
        sizeKB: Math.round(img.data.length * 0.75 / 1024)
      })),
      stylesheets: this.structure.stylesheets.map(css => ({
        id: css.id,
        href: css.href,
        sizeKB: Math.round(css.content.length / 1024)
      }))
    };

    const summaryFile = outputFile.replace('.json', '-summary.json');
    await writeFile(summaryFile, JSON.stringify(summary, null, 2), 'utf-8');
    console.log(`📋 Resumo salvo em: ${summaryFile}`);
  }

  getStructure(): EpubStructure {
    return this.structure;
  }
}

// Função principal
async function main() {
  try {
    const epubPath = './book.epub';
    const outputFile = './epub-complete-structure.json';

    const extractor = new AdvancedEpubExtractor();
    
    // Carrega e extrai tudo
    await extractor.loadEpub(epubPath);
    await extractor.extractFullStructure();
    
    // Salva a estrutura completa
    await extractor.saveFullStructure(outputFile);

    const structure = extractor.getStructure();
    console.log(`\n🎉 Processo concluído com sucesso!`);
    console.log(`📖 Livro: "${structure.metadata.title}"`);
    console.log(`👤 Autor: ${structure.metadata.creator}`);
    console.log(`🌍 Idioma: ${structure.metadata.language}`);
    
    if (structure.metadata.coverImage) {
      console.log(`📚 Capa identificada: ${structure.manifest[structure.metadata.coverImage]?.href}`);
    }

  } catch (error) {
    console.error('❌ Erro:', error);
    process.exit(1);
  }
}

// Executa se for o arquivo principal
if (import.meta.main) {
  main();
}
