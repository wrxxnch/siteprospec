# API de dados e placeholders para templates HTML

A aplicação consulta os dados do local pelo fluxo Google Maps/SearchApi.io e transforma o registro recebido em valores para os templates HTML. O objeto abaixo é o exemplo fornecido para BUDDIES COFFEE. `reviews_link` e `photos_link` são URLs de SerpApi presentes no exemplo; o app não chama esses links.

## Registro de exemplo

```json
{
  "position": 1,
  "title": "BUDDIES COFFEE",
  "place_id": "ChIJo20fEQpZwokRW7sSJjFierw",
  "data_id": "0x89c2590a111f6da3:0xbc7a62312612bb5b",
  "rating": 4.9,
  "reviews": 1291,
  "type": "Coffee shop",
  "types": ["Coffee shop", "Coffee roastery", "Coffee stand", "Coffee store", "Espresso bar"],
  "address": "226 E 3rd St, New York, NY 10009",
  "country": "United States",
  "open_state": "Open · Closes 4 PM",
  "phone": "(212) 203-1918",
  "website": "http://buddiescoffeenyc.com/",
  "gps_coordinates": {
    "latitude": 40.722209,
    "longitude": -73.98217249999999
  },
  "thumbnail": "https://lh3.googleusercontent.com/grass-cs/AABkmLe3pkFd1rxHXdoxCY8l27FmT4vEacXrXRg7aZh0Icu8TJVN19OlUKqJqYDQu04dzCdOxhVagIUAI_dYb7-zDvXDcDDk5AYqvv0Q1jx20WahZDed7IhLonPYPHC1oCQgGdxynqM-w6dd6Vnr=w1000-h1000-c-n"
}
```

O app lê o registro de local da resposta SearchApi.io e aceita o nome em `title` ou `name`, a categoria em `type`, `types[0]` ou `category`, e o total de avaliações em `reviews` ou `reviews_count`. `gps_coordinates.latitude` e `gps_coordinates.longitude` são copiados para latitude e longitude. `thumbnail` vira a primeira foto; fotos adicionais podem vir na lista `photos` da resposta. O Instagram não aparece nesse objeto e deve ser informado no painel. IDs, horários semanais e links auxiliares não têm placeholders próprios nesta versão.

## Placeholders disponíveis

| Placeholder | Campo do registro | Valor neste exemplo |
|---|---|---|
| `$nomeempresa` | `title` ou `name` | `BUDDIES COFFEE` |
| `$location` | `address` | `226 E 3rd St, New York, NY 10009` |
| `$telefone` | `phone` | `(212) 203-1918` |
| `$instagram` | Preenchido manualmente no painel | Vazio; não veio no JSON |
| `$categoria` ou `$type` | `type`, `types[0]` ou `category` | `Coffee shop` |
| `$avaliacao` ou `$rating` | `rating` | `4.9` |
| `$avaliacoes` ou `$reviews` | `reviews` ou `reviews_count` | `1.291` |
| `$horario` ou `$open_state` | `open_state` ou `hours` | `Open · Closes 4 PM` |
| `$website` | `website` | `http://buddiescoffeenyc.com/` |
| `$pais` ou `$country` | `country` | `United States` |
| `$latitude` | `gps_coordinates.latitude` | `40.722209` |
| `$longitude` | `gps_coordinates.longitude` | `-73.9821725` |
| `$foto1` a `$foto12` | Fotos em ordem; `thumbnail` é a primeira quando disponível | URL de cada foto |
| `$fotos` | Macro da galeria | Gera tags `<img>` para as fotos disponíveis |

Os aliases em inglês (`$rating`, `$reviews`, `$open_state`, `$country` e `$type`) facilitam pedir a uma IA um novo HTML usando os nomes do JSON. Tokens sem valor são substituídos por texto vazio. Para Instagram, informe um `@usuário` ou uma URL de perfil; o renderizador transforma o usuário em endereço `instagram.com`.

Use valores de texto em conteúdo e atributos HTML. Para telefone, use `href="tel:$telefone"`; para Instagram e website, use `href="$instagram"` e `href="$website"`. As URLs são escapadas e o website aceita somente `http` ou `https`. `$fotos` gera as imagens da galeria, enquanto `$foto1`, `$foto2` e os demais tokens podem ser usados individualmente.

## Criar e usar um template

1. Abra **Templates** e escolha **Criar Template Personalizado**.
2. O campo abre com o primeiro exemplo compartilhado. Escolha outro em **Exemplos HTML compartilhados** e clique **Carregar no editor**.
3. Use **Copiar HTML** para copiar o código. **Copiar api.md** copia esta referência. **Restaurar exemplo** carrega o primeiro exemplo compartilhado.
4. O preview usa dados de BUDDIES COFFEE e três fotos ilustrativas.
5. Salve o template e selecione-o para a empresa desejada.
6. Analise o link do Google Maps. Preencha o Instagram manualmente se quiser usar `$instagram`.
7. Gere ou exporte a página. O sistema substitui os tokens pelos dados do local.

O arquivo [`template-exemplo.html`](./template-exemplo.html) é uma página completa de cafeteria com estes placeholders. Você pode colá-lo no editor ou usá-lo como referência para pedir uma variação a uma IA.

## Painel administrativo de exemplos HTML

Todos os usuários podem carregar exemplos da biblioteca compartilhada. Administradores autenticados veem o **Painel de exemplos HTML**. Nele podem criar, editar, pré-visualizar e remover exemplos.

As mudanças ficam no servidor e aparecem para os usuários quando reabrem a aplicação. Se a biblioteca ainda estiver vazia, o exemplo padrão continua disponível.

`GET /api/html-examples` permite leitura pública. Para salvar, use `PUT /api/admin/html-examples` com um Firebase ID token no cabeçalho `Authorization: Bearer ...`. O servidor confirma o papel de administrador e valida os limites antes de salvar.

O corpo da requisição contém a lista de exemplos:

```json
{
  "examples": [
    {
      "id": "exemplo-1",
      "name": "Cafeteria",
      "description": "Página para cafés",
      "html": "<!doctype html>..."
    }
  ]
}
```

## Prompt para gerar outro template com IA

Copie este pedido e anexe ou cole o conteúdo de `template-exemplo.html`:

> Crie uma nova página HTML completa, responsiva e acessível para uma cafeteria, inspirada nos dados de BUDDIES COFFEE em Nova York. Use CSS dentro de `<style>`, sem frameworks nem bibliotecas externas. Preserve literalmente estes placeholders, sem trocá-los por valores fixos: `$nomeempresa`, `$location`, `$telefone`, `$instagram`, `$categoria`, `$avaliacao`, `$avaliacoes`, `$horario`, `$website`, `$pais`, `$latitude`, `$longitude`, `$foto1` até `$foto12` e `$fotos`. Use `href="tel:$telefone"` para ligar, `href="$instagram"` para Instagram, `$fotos` para a galeria e os tokens individuais quando fizer sentido. Entregue somente o documento HTML, começando em `<!doctype html>`.

O preview do editor é isolado e não executa scripts. O HTML exportado é a página final; inclua apenas código que você confia.
