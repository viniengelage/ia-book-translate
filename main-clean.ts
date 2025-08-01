#!/usr/bin/env bun

/**
 * Script principal para tradução de EPUB
 * Apenas as funções essenciais: extrair e traduzir
 */

import { existsSync } from 'fs';
import { spawn } from 'child_process';

function printHeader() {
  console.log('📚 EPUB TRANSLATOR');
  console.log('==================');
  console.log('Tradutor de livros EPUB com IA do Google\n');
}

function printHelp() {
  console.log('🛠️  COMANDOS DISPONÍVEIS:\n');
  console.log('1️⃣  extract      - Extrai estrutura do EPUB');
  console.log('2️⃣  translate    - Traduz o livro completo (Gemini 2.0 Flash Exp)');
  console.log('3️⃣  status       - Verifica status dos arquivos');
  console.log('4️⃣  chapters     - Lista capítulos traduzidos');
  console.log('❓ help         - Mostra esta ajuda\n');
  console.log('💡 Exemplo: bun run main.ts extract');
  console.log('💡 Exemplo: bun run main.ts translate');
  console.log('💡 Para começar: coloque seu livro como "book.epub" e configure o .env\n');
}

function checkFiles() {
  const files = {
    'book.epub': '📖 Arquivo EPUB original',
    '.env': '🔑 Configurações da API Google',
    'epub-complete-structure.json': '📋 Estrutura extraída',
    'translation-progress.json': '📊 Progresso da tradução',
    'translations/': '📁 Capítulos traduzidos'
  };

  console.log('📁 STATUS DOS ARQUIVOS:\n');
  
  for (const [file, description] of Object.entries(files)) {
    const exists = existsSync(file);
    const status = exists ? '✅' : '❌';
    console.log(`${status} ${description}: ${file}`);
  }
  
  // Contar capítulos traduzidos
  if (existsSync('translations')) {
    const { readdirSync } = require('fs');
    const translatedFiles = readdirSync('translations').filter((f: string) => f.endsWith('.json'));
    console.log(`📚 Capítulos traduzidos: ${translatedFiles.length}`);
  }
  
  console.log('');
}

function runCommand(command: string): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn('bun', ['run', command], {
      stdio: 'inherit',
      cwd: process.cwd()
    });

    child.on('close', (code) => {
      resolve(code || 0);
    });

    child.on('error', (error) => {
      console.error('❌ Erro ao executar comando:', error);
      resolve(1);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  printHeader();

  if (!command || command === 'help') {
    printHelp();
    return;
  }

  switch (command) {
    case 'extract':
      console.log('🔍 Extraindo estrutura do EPUB...\n');
      if (!existsSync('book.epub')) {
        console.log('❌ Arquivo book.epub não encontrado!');
        console.log('💡 Coloque seu arquivo EPUB na raiz do projeto com o nome "book.epub"');
        return;
      }
      await runCommand('epub-extractor.ts');
      break;

    case 'translate':
      console.log('🌍 Iniciando tradução com Gemini 2.0 Flash Experimental...\n');
      if (!existsSync('epub-complete-structure.json')) {
        console.log('❌ Estrutura do EPUB não encontrada!');
        console.log('💡 Execute primeiro: bun run main.ts extract');
        return;
      }
      if (!existsSync('.env')) {
        console.log('❌ Arquivo .env não encontrado!');
        console.log('💡 Crie um arquivo .env com: GOOGLE_GENERATIVE_AI_API_KEY=sua_chave_aqui');
        return;
      }
      console.log('🚀 Usando modelo experimental gratuito do Google');
      console.log('⚠️  Delays longos entre requests para evitar limites');
      console.log('⚠️  Tradução pode demorar várias horas\n');
      await runCommand('ultra-slow-translator.ts');
      break;

    case 'chapters':
      console.log('📚 Listando capítulos traduzidos...\n');
      if (existsSync('translations')) {
        const { readdirSync } = require('fs');
        const files = readdirSync('translations').filter((f: string) => f.endsWith('.json'));
        console.log(`📖 Total de capítulos traduzidos: ${files.length}\n`);
        files.slice(0, 15).forEach((file: string, index: number) => {
          console.log(`${index + 1}. ${file}`);
        });
        if (files.length > 15) {
          console.log(`... e mais ${files.length - 15} capítulos`);
        }
      } else {
        console.log('❌ Pasta de traduções não encontrada!');
        console.log('💡 Execute primeiro: bun run main.ts translate');
      }
      console.log('');
      break;

    case 'status':
      checkFiles();
      break;

    default:
      console.log(`❌ Comando desconhecido: ${command}\n`);
      printHelp();
      break;
  }
}

if (import.meta.main) {
  main().catch(console.error);
}
