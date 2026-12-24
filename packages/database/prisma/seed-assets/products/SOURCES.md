# Demo product photos

Photos for the demo store "Trama Moda", uploaded by `pnpm db:seed:demo` when
S3/MinIO is configured (`S3_*` in `.env`, see `UPGRADES.md`). Without storage the
seed skips them with one log line.

## Naming convention

- One file per product. Name = product name in kebab-case, lowercase, without
  accents: `Calça Jeans Reta` -> `calca-jeans-reta.jpg`.
- Optional per-color file: `calca-jeans-reta--azul.jpg` sets the image of every
  variant of that product whose color is "Azul" (color in kebab-case as well).
- Accepted extensions: `.jpg`, `.jpeg`, `.png`, `.webp` (max 5 MB, same limit as
  the API). Square images, about 640 px or more, look best on the cashier grid.
- A product without a file keeps no image. A file that matches no product (or no
  color) is reported in the seed log and ignored. Files in subfolders
  (`_unassigned/`) are never read.
- Re-running the seed is idempotent: keys are derived from the file content, so
  nothing is uploaded again unless a file changes.

## Files in place (9 of 40)

| Product | Expected file | Exists |
|---|---|---|
| Camiseta Básica | `camiseta-basica.jpg` | yes |
| Camiseta Oversized | `camiseta-oversized.jpg` | no |
| Camiseta Regata | `camiseta-regata.jpg` | no |
| Camiseta Polo | `camiseta-polo.jpg` | no |
| Camiseta Estampada | `camiseta-estampada.jpg` | no |
| Baby Look | `baby-look.jpg` | no |
| Blusa Cropped | `blusa-cropped.jpg` | no |
| Blusa Manga Longa | `blusa-manga-longa.jpg` | no |
| Blusa Canelada | `blusa-canelada.jpg` | no |
| Camisa Social Feminina | `camisa-social-feminina.jpg` | yes |
| Camisa de Linho | `camisa-de-linho.jpg` | no |
| Calça Jeans Skinny | `calca-jeans-skinny.jpg` | no |
| Calça Jeans Reta | `calca-jeans-reta.jpg` | yes |
| Calça de Alfaiataria | `calca-de-alfaiataria.jpg` | no |
| Calça Legging | `calca-legging.jpg` | no |
| Short Jeans | `short-jeans.jpg` | no |
| Bermuda de Sarja | `bermuda-de-sarja.jpg` | yes |
| Vestido Midi | `vestido-midi.jpg` | yes |
| Vestido Curto Floral | `vestido-curto-floral.jpg` | no |
| Vestido Longo | `vestido-longo.jpg` | no |
| Vestido Tubinho | `vestido-tubinho.jpg` | no |
| Macacão Longo | `macacao-longo.jpg` | no |
| Moletom Canguru | `moletom-canguru.jpg` | yes |
| Moletom com Zíper | `moletom-com-ziper.jpg` | no |
| Jaqueta Jeans | `jaqueta-jeans.jpg` | yes |
| Casaco de Tricô | `casaco-de-trico.jpg` | no |
| Colete Matelassê | `colete-matelasse.jpg` | no |
| Cinto de Couro | `cinto-de-couro.jpg` | yes |
| Boné | `bone.jpg` | yes |
| Bolsa Tiracolo | `bolsa-tiracolo.jpg` | no |
| Carteira | `carteira.jpg` | no |
| Lenço de Seda | `lenco-de-seda.jpg` | no |
| Meia Cano Médio | `meia-cano-medio.jpg` | no |
| Brinco Argola | `brinco-argola.jpg` | no |
| Colar Dourado | `colar-dourado.jpg` | no |
| Óculos de Sol | `oculos-de-sol.jpg` | no |
| Chapéu de Palha | `chapeu-de-palha.jpg` | no |
| Sandália Rasteira | `sandalia-rasteira.jpg` | no |
| Tênis Casual | `tenis-casual.jpg` | no |
| Retalho de Tecido (kg) | `retalho-de-tecido-kg.jpg` | no |

## Sources and licences

Copied from the v2 mockup folder (`design/mockups/v2/img/`, consulted 2026-12-24).

| File | Source | Licence |
|---|---|---|
| `camiseta-basica.jpg`, `calca-jeans-reta.jpg`, `vestido-midi.jpg`, `camisa-social-feminina.jpg`, `jaqueta-jeans.jpg`, `moletom-canguru.jpg`, `bermuda-de-sarja.jpg` | AI-generated (gpt-image-2.6, via OpenBot, Dec 2026): catalog-style product photos on an off-white background, no brand or text | Free to use for this demo |
| `cinto-de-couro.jpg` | Rawpixel, "Leather belt" (via Openverse, id 9d6ab226-92f3-46b1-947b-78dc1c3730a9); cropped square, background lightened and tinted `#efece7` | CC0 |
| `bone.jpg` | Wikimedia Commons, `File:Baseball cap.jpg`; padded to square, background tinted `#efece7` | Public domain |
| `_unassigned/saia.jpg` | AI-generated, same batch (burgundy pleated skirt) | Free to use for this demo |

`_unassigned/saia.jpg` is kept for later: the demo catalog has no skirt. Rename it
to `<product>.jpg` and move it up if a skirt product is added to the seed.

The two real photos have a different framing from the AI-generated ones.
