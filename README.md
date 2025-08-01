# 📚 EPUB Translator

Tradutor simples de livros EPUB usando IA do Google (Gemini 2.0 Flash Experimental).

## 🚀 Como usar

### 1️⃣ **Configuração inicial**

```bash
# 1. Instalar dependências
bun install

# 2. Configurar API key do Google
cp .env.example .env
# Edite o .env e adicione sua chave: GOOGLE_GENERATIVE_AI_API_KEY=sua_chave_aqui

# 3. Colocar seu livro EPUB
# Renomeie seu arquivo para "book.epub" e coloque na raiz do projeto
```

### 2️⃣ **Tradução**

```bash
# Extrair estrutura do EPUB
bun run main.ts extract

# Traduzir o livro completo
bun run main.ts translate

# Ver progresso
bun run main.ts status
bun run main.ts chapters
```

## 📋 **Comandos**

- `extract` - Extrai a estrutura do EPUB
- `translate` - Traduz usando Gemini 2.0 Flash Exp (gratuito)
- `status` - Mostra status dos arquivos
- `chapters` - Lista capítulos traduzidos
- `help` - Mostra ajuda

## ⚠️ **Limitações**

- **Tradução lenta**: Delays longos para evitar limites de quota
- **Requer paciência**: Pode levar várias horas para livros grandes
- **Modelo experimental**: Gemini 2.0 Flash Exp é gratuito mas pode ter instabilidades

## 🗂️ **Estrutura do projeto**

```
book.epub                     # Seu livro original
.env                          # Chave da API Google
epub-complete-structure.json  # Estrutura extraída
translation-progress.json     # Progresso da tradução
translations/                 # Capítulos traduzidos
```

## 🛠️ **Troubleshooting**

**Erro de quota exceeded?**
- Aguarde algumas horas e tente novamente
- O tradutor salva progresso automaticamente
- Pode continuar de onde parou

**Arquivo não encontrado?**
- Verifique se o arquivo se chama exatamente `book.epub`
- Execute `bun run main.ts status` para ver todos os arquivos

**API key inválida?**
- Verifique sua chave em: https://ai.google.dev/
- Certifique-se de que está no arquivo `.env`
# ia-book-translate
