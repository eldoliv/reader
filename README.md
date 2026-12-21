# Leitor

Leitor pessoal de mangás, novels, livros, vídeos e áudios que roda inteiro no navegador. Os arquivos ficam nas suas pastas do Google Drive ou numa pasta do seu computador; o site é só código estático, sem servidor próprio.

- Formatos: pastas de imagens (JPG, PNG, WEBP, AVIF, GIF), CBZ/ZIP, CBR/RAR/CB7/7Z, PDF, EPUB, TXT/MD, vídeo (MP4, WEBM, MOV…) e áudio (MP3, M4A/M4B, OGG, FLAC…).
- Guarda onde você parou, favoritos, categorias e marcadores no seu próprio Drive (pasta oculta de dados do app).
- Pastas chamadas “Mangás”, “Novel”, “Livro”, “Vídeos” ou “Áudios” na raiz de uma fonte separam as categorias. Cada pasta dentro delas é uma obra; as subpastas da obra são capítulos.

## Usar com a sua conta

O ID de cliente OAuth deste repositório só funciona no endereço do dono e está restrito a contas autorizadas. Para publicar a sua cópia, crie o seu próprio app no Google:

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um projeto e ative a **Google Drive API**.
2. Em **Google Auth Platform → Branding**, preencha o nome do app e o seu e-mail.
3. Em **Público-alvo**, escolha **Externo**, deixe em **Testando** e adicione o seu e-mail em **Usuários de teste**. Só as contas dessa lista conseguem entrar.
4. Em **Acesso a dados**, adicione os escopos `.../auth/drive.readonly` e `.../auth/drive.appdata`.
5. Em **Clientes**, crie um cliente do tipo **Aplicativo da Web** e, em **Origens JavaScript autorizadas**, coloque o endereço onde o site vai ficar (ex.: `https://seu-usuario.github.io`). Não precisa de URI de redirecionamento nem de chave secreta.
6. Troque o valor de `CLIENT_ID` no início de [`js/nucleo.js`](js/nucleo.js) pelo ID do seu cliente.
7. Publique o repositório no GitHub Pages (Settings → Pages → branch `main`, pasta raiz).

Nunca coloque a chave secreta do cliente no site; o login usa só o ID, que é público.

## Testar no computador

```
node servir-local.js
```

Abre em `http://localhost:8080`. Para entrar com o Google nesse endereço, adicione `http://localhost:8080` às origens autorizadas do seu cliente enquanto estiver testando.

## Bibliotecas

[JSZip](https://stuk.github.io/jszip/), [pdf.js](https://mozilla.github.io/pdf.js/) e [epub.js](https://github.com/futurepress/epub.js) vêm de CDN; [libarchive.js](https://github.com/nika-begiashvili/libarchivejs) está em `vendor/` (licença em `vendor/libarchive/LICENSE`).
