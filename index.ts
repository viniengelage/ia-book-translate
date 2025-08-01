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
}

class EpubReader {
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
    opfPath: ''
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

  async parseMetadata(): Promise<EpubMetadata> {
    if (!this.zip) throw new Error('EPUB não carregado');

    // Procura pelo arquivo container.xml
    const containerFile = this.zip.file('META-INF/container.xml');
    if (!containerFile) {
      throw new Error('Arquivo container.xml não encontrado');
    }

    const containerContent = await containerFile.async('text');
    const containerDoc = parse(containerContent);
    
    // Encontra o caminho do arquivo OPF
    const rootfileElement = containerDoc.querySelector('rootfile');
    if (!rootfileElement) {
      throw new Error('Elemento rootfile não encontrado');
    }

    const opfPath = rootfileElement.getAttribute('full-path');
    if (!opfPath) {
      throw new Error('Caminho OPF não encontrado');
    }

    // Lê o arquivo OPF para extrair metadados
    const opfFile = this.zip.file(opfPath);
    if (!opfFile) {
      throw new Error(`Arquivo OPF não encontrado: ${opfPath}`);
    }

    const opfContent = await opfFile.async('text');
    const opfDoc = parse(opfContent);

    // Extrai metadados
    this.metadata = {
      title: opfDoc.querySelector('dc\\:title, title')?.text || 'Título não encontrado',
      creator: opfDoc.querySelector('dc\\:creator, creator')?.text || 'Autor não encontrado',
      language: opfDoc.querySelector('dc\\:language, language')?.text || 'pt',
      identifier: opfDoc.querySelector('dc\\:identifier, identifier')?.text || 'ID não encontrado'
    };

    console.log('📋 Metadados extraídos:', this.metadata);
    return this.metadata;
  }

  async extractChapters(): Promise<Chapter[]> {
    if (!this.zip) throw new Error('EPUB não carregado');

    // Procura pelo arquivo container.xml
    const containerFile = this.zip.file('META-INF/container.xml');
    if (!containerFile) {
      throw new Error('Arquivo container.xml não encontrado');
    }

    const containerContent = await containerFile.async('text');
    const containerDoc = parse(containerContent);
    
    const rootfileElement = containerDoc.querySelector('rootfile');
    if (!rootfileElement) {
      throw new Error('Elemento rootfile não encontrado');
    }

    const opfPath = rootfileElement.getAttribute('full-path');
    if (!opfPath) {
      throw new Error('Caminho OPF não encontrado');
    }

    // Lê o arquivo OPF
    const opfFile = this.zip.file(opfPath);
    if (!opfFile) {
      throw new Error(`Arquivo OPF não encontrado: ${opfPath}`);
    }

    const opfContent = await opfFile.async('text');
    const opfDoc = parse(opfContent);

    // Encontra a ordem dos arquivos no spine
    const spineItems = opfDoc.querySelectorAll('spine itemref');
    const manifestItems = opfDoc.querySelectorAll('manifest item');

    // Cria um mapa de ID para href
    const idToHref: { [key: string]: string } = {};
    manifestItems.forEach(item => {
      const id = item.getAttribute('id');
      const href = item.getAttribute('href');
      if (id && href) {
        idToHref[id] = href;
      }
    });

    // Processa os capítulos na ordem do spine
    const opfDir = path.dirname(opfPath);
    this.chapters = [];

    console.log(`📁 Diretório base OPF: ${opfDir}`);
    console.log(`📊 Encontrados ${spineItems.length} itens no spine`);

    for (let i = 0; i < spineItems.length; i++) {
      const spineItem = spineItems[i];
      if (!spineItem) continue;
      
      const idref = spineItem.getAttribute('idref');
      
      if (!idref || !idToHref[idref]) continue;

      const href = idToHref[idref];
      
      // Tenta diferentes caminhos possíveis
      const possiblePaths = [
        opfDir ? `${opfDir}/${href}` : href,
        href,
        `OEBPS/${href}`,
        `OPS/${href}`,
        `text/${href}`,
        `content/${href}`
      ];

      let chapterFile = null;
      let usedPath = '';

      // Tenta encontrar o arquivo em diferentes localizações
      for (const testPath of possiblePaths) {
        chapterFile = this.zip.file(testPath);
        if (chapterFile) {
          usedPath = testPath;
          break;
        }
      }

      if (!chapterFile) {
        console.warn(`⚠️  Arquivo de capítulo não encontrado em nenhum caminho: ${href}`);
        
        // Lista arquivos disponíveis para debug
        if (i === 0) {
          console.log('🔍 Listando alguns arquivos disponíveis no ZIP:');
          const fileList = Object.keys(this.zip.files).slice(0, 10);
          fileList.forEach(f => console.log(`   - ${f}`));
          if (Object.keys(this.zip.files).length > 10) {
            console.log(`   ... e mais ${Object.keys(this.zip.files).length - 10} arquivos`);
          }
        }
        continue;
      }

      try {
        const chapterContent = await chapterFile.async('text');
        const chapterDoc = parse(chapterContent);

        // Extrai o título do capítulo
        let title = chapterDoc.querySelector('h1, h2, h3, h4, h5, h6, title')?.text?.trim();
        if (!title || title.length === 0) {
          // Tenta extrair título de diferentes formas
          const possibleTitles = [
            chapterDoc.querySelector('[class*="title"], [class*="chapter"]')?.text?.trim(),
            chapterDoc.querySelector('p')?.text?.trim()?.split('.')[0],
            path.basename(href, path.extname(href))
          ];
          
          title = possibleTitles.find(t => t && t.length > 0 && t.length < 100) || `Capítulo ${i + 1}`;
        }

        // Extrai o conteúdo do texto
        const bodyElement = chapterDoc.querySelector('body');
        let textContent = '';
        
        if (bodyElement) {
          // Remove scripts, estilos e elementos desnecessários
          bodyElement.querySelectorAll('script, style, .header, .footer, nav').forEach(el => el.remove());
          
          // Extrai texto de parágrafos principalmente
          const paragraphs = bodyElement.querySelectorAll('p, div');
          if (paragraphs.length > 0) {
            textContent = paragraphs.map(p => p.text.trim()).filter(t => t.length > 0).join('\n\n');
          } else {
            textContent = bodyElement.text;
          }
        } else {
          textContent = chapterDoc.text;
        }

        // Limpa o texto
        textContent = textContent
          .replace(/\s+/g, ' ')
          .replace(/\n\s*\n/g, '\n\n')
          .replace(/^\s+|\s+$/g, '')
          .trim();

        // Só inclui se tiver conteúdo significativo
        if (textContent.length > 200) {
          this.chapters.push({
            title: title.substring(0, 100), // Limita o tamanho do título
            content: textContent,
            index: this.chapters.length + 1, // Usa índice sequencial
            id: idref
          });

          console.log(`📄 Capítulo extraído: "${title}" (${textContent.length} caracteres) [${usedPath}]`);
        } else {
          console.log(`⏭️  Pulando arquivo pequeno: ${href} (${textContent.length} caracteres)`);
        }
      } catch (error) {
        console.warn(`⚠️  Erro ao processar capítulo ${i + 1}:`, error);
      }
    }

    // Se não encontrou capítulos no spine, tenta uma abordagem mais agressiva
    if (this.chapters.length === 0) {
      console.log('🔍 Nenhum capítulo encontrado no spine, tentando busca em todos os arquivos HTML...');
      
      const allFiles = Object.keys(this.zip.files);
      const htmlFiles = allFiles.filter(f => 
        f.endsWith('.html') || f.endsWith('.xhtml') || f.endsWith('.htm')
      ).sort();

      for (let i = 0; i < htmlFiles.length; i++) {
        const filePath = htmlFiles[i];
        if (!filePath) continue;
        
        const file = this.zip.file(filePath);
        
        if (!file) continue;

        try {
          const content = await file.async('text');
          const doc = parse(content);
          
          const body = doc.querySelector('body');
          if (!body) continue;

          body.querySelectorAll('script, style').forEach(el => el.remove());
          const text = body.text.replace(/\s+/g, ' ').trim();

          if (text.length > 200) {
            let title = doc.querySelector('h1, h2, h3, title')?.text?.trim() || 
                       path.basename(filePath, path.extname(filePath));

            this.chapters.push({
              title: title.substring(0, 100),
              content: text,
              index: this.chapters.length + 1,
              id: `file_${i}`
            });

            console.log(`📄 Arquivo HTML processado: "${title}" (${text.length} caracteres) [${filePath}]`);
          }
        } catch (error) {
          console.warn(`⚠️  Erro ao processar arquivo ${filePath}:`, error);
        }
      }
    }

    console.log(`✅ ${this.chapters.length} capítulos extraídos`);
    return this.chapters;
  }

  async saveChapters(outputDir: string = './chapters'): Promise<void> {
    if (this.chapters.length === 0) {
      throw new Error('Nenhum capítulo foi extraído');
    }

    // Cria o diretório de saída
    if (!existsSync(outputDir)) {
      await mkdir(outputDir, { recursive: true });
    }

    // Salva os metadados
    const metadataPath = path.join(outputDir, 'metadata.json');
    await writeFile(metadataPath, JSON.stringify(this.metadata, null, 2));
    console.log(`💾 Metadados salvos em: ${metadataPath}`);

    // Salva cada capítulo
    for (const chapter of this.chapters) {
      const filename = `chapter-${String(chapter.index).padStart(3, '0')}.txt`;
      const filePath = path.join(outputDir, filename);
      
      const content = `TÍTULO: ${chapter.title}\n\n${chapter.htmlContent}`;
      await writeFile(filePath, content, 'utf-8');
      
      console.log(`💾 Capítulo salvo: ${filename}`);
    }

    // Salva um arquivo de índice
    const indexContent = this.chapters.map(ch => 
      `${ch.index}. ${ch.title} (${ch.content.length} caracteres)`
    ).join('\n');
    
    const indexPath = path.join(outputDir, 'index.txt');
    await writeFile(indexPath, indexContent);
    console.log(`📋 Índice salvo em: ${indexPath}`);
  }

  getChapters(): Chapter[] {
    return this.chapters;
  }

  getMetadata(): EpubMetadata {
    return this.metadata;
  }
}

// Função principal
async function main() {
  try {
    const epubPath = './book.epub';
    const outputDir = './chapters';

    console.log('🚀 Iniciando extração do EPUB...\n');

    const reader = new EpubReader();
    
    // Carrega o arquivo EPUB
    await reader.loadEpub(epubPath);
    
    // Extrai metadados
    await reader.parseMetadata();
    
    // Extrai capítulos
    await reader.extractChapters();
    
    // Salva os capítulos
    await reader.saveChapters(outputDir);

    console.log('\n✅ Processo concluído com sucesso!');
    console.log(`📁 Capítulos salvos em: ${outputDir}`);
    
    const chapters = reader.getChapters();
    console.log(`📊 Total de capítulos: ${chapters.length}`);
    console.log(`📖 Livro: ${reader.getMetadata().title}`);
    console.log(`👤 Autor: ${reader.getMetadata().creator}`);

  } catch (error) {
    console.error('❌ Erro:', error);
    process.exit(1);
  }
}

// Executa se for o arquivo principal
if (import.meta.main) {
  main();
}