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

## Files in place (26 of 40)

| Product | Expected file | Exists |
|---|---|---|
| Camiseta Básica | `camiseta-basica.jpg` | yes |
| Camiseta Oversized | `camiseta-oversized.jpg` | no |
| Camiseta Regata | `camiseta-regata.jpg` | no |
| Camiseta Polo | `camiseta-polo.jpg` | yes |
| Camiseta Estampada | `camiseta-estampada.jpg` | no |
| Baby Look | `baby-look.jpg` | yes |
| Blusa Cropped | `blusa-cropped.jpg` | no |
| Blusa Manga Longa | `blusa-manga-longa.jpg` | yes |
| Blusa Canelada | `blusa-canelada.jpg` | no |
| Camisa Social Feminina | `camisa-social-feminina.jpg` | yes |
| Camisa de Linho | `camisa-de-linho.jpg` | yes |
| Calça Jeans Skinny | `calca-jeans-skinny.jpg` | yes |
| Calça Jeans Reta | `calca-jeans-reta.jpg` | yes |
| Calça de Alfaiataria | `calca-de-alfaiataria.jpg` | no |
| Calça Legging | `calca-legging.jpg` | no |
| Short Jeans | `short-jeans.jpg` | yes |
| Bermuda de Sarja | `bermuda-de-sarja.jpg` | yes |
| Vestido Midi | `vestido-midi.jpg` | yes |
| Vestido Curto Floral | `vestido-curto-floral.jpg` | no |
| Vestido Longo | `vestido-longo.jpg` | no |
| Vestido Tubinho | `vestido-tubinho.jpg` | no |
| Macacão Longo | `macacao-longo.jpg` | no |
| Moletom Canguru | `moletom-canguru.jpg` | yes |
| Moletom com Zíper | `moletom-com-ziper.jpg` | no |
| Jaqueta Jeans | `jaqueta-jeans.jpg` | yes |
| Casaco de Tricô | `casaco-de-trico.jpg` | yes |
| Colete Matelassê | `colete-matelasse.jpg` | no |
| Cinto de Couro | `cinto-de-couro.jpg` | yes |
| Boné | `bone.jpg` | yes |
| Bolsa Tiracolo | `bolsa-tiracolo.jpg` | yes |
| Carteira | `carteira.jpg` | yes |
| Lenço de Seda | `lenco-de-seda.jpg` | no |
| Meia Cano Médio | `meia-cano-medio.jpg` | yes |
| Brinco Argola | `brinco-argola.jpg` | yes |
| Colar Dourado | `colar-dourado.jpg` | yes |
| Óculos de Sol | `oculos-de-sol.jpg` | yes |
| Chapéu de Palha | `chapeu-de-palha.jpg` | yes |
| Sandália Rasteira | `sandalia-rasteira.jpg` | yes |
| Tênis Casual | `tenis-casual.jpg` | yes |
| Retalho de Tecido (kg) | `retalho-de-tecido-kg.jpg` | yes |

## Sources and licences

Real photos (23 files): Unsplash, under the Unsplash License (https://unsplash.com/license),
consulted 2026-12-24. Each was cropped or padded to 1000x1000 px on a `#efece7`
background and saved as JPEG under 200 KB. Attribution is a courtesy, not required.

| File | Source | Author | Licence |
|---|---|---|---|
| `camiseta-basica.jpg` | https://unsplash.com/photos/4rUYuwJ2vGw | @mockupbee | Unsplash License |
| `camiseta-polo.jpg` | https://unsplash.com/photos/WagwAh8U6LU | @blueeyeaa | Unsplash License |
| `baby-look.jpg` | https://unsplash.com/photos/fRYiPM3mNXQ | @marylooo | Unsplash License |
| `blusa-manga-longa.jpg` | https://unsplash.com/photos/jo_Hv1_JJSs | @bwl667 | Unsplash License |
| `camisa-social-feminina.jpg` | https://unsplash.com/photos/RqYTuWkTdEs | @shivsantos | Unsplash License |
| `camisa-de-linho.jpg` | https://unsplash.com/photos/S4f4apZd-hA | @tonnnyj | Unsplash License |
| `calca-jeans-skinny.jpg` | https://unsplash.com/photos/aO5KpUZ8bSc | @blueeyeaa | Unsplash License |
| `calca-jeans-reta.jpg` | https://unsplash.com/photos/nC4-PXzKZcI | @pesce | Unsplash License |
| `short-jeans.jpg` | https://unsplash.com/photos/Hd4nlxLgIbA | @enginakyurt | Unsplash License |
| `jaqueta-jeans.jpg` | https://unsplash.com/photos/LdekusMFSsA | @enginakyurt | Unsplash License |
| `casaco-de-trico.jpg` | https://unsplash.com/photos/Dy_WYJHrhO8 | @rapitaihor | Unsplash License |
| `cinto-de-couro.jpg` | https://unsplash.com/photos/4dnwmUzfqRY | @fashionneedles | Unsplash License |
| `bone.jpg` | https://unsplash.com/photos/t8HiP3e5abg | @mediamodifier | Unsplash License |
| `bolsa-tiracolo.jpg` | https://unsplash.com/photos/hWs4qKwJkD4 | @maryamnemati | Unsplash License |
| `carteira.jpg` | https://unsplash.com/photos/vCLzqu_xpzw | @fzfte | Unsplash License |
| `meia-cano-medio.jpg` | https://unsplash.com/photos/YHmZBuNCLvQ | @mockupgraphics | Unsplash License |
| `brinco-argola.jpg` | https://unsplash.com/photos/leFR7Fj3J6I | @hierba | Unsplash License |
| `colar-dourado.jpg` | https://unsplash.com/photos/aldDZePniqg | @sfhashemi | Unsplash License |
| `oculos-de-sol.jpg` | https://unsplash.com/photos/iGlXrsB6YVw | @jespernice | Unsplash License |
| `chapeu-de-palha.jpg` | https://unsplash.com/photos/Sh1pYWLZQlM | @enginakyurt | Unsplash License |
| `sandalia-rasteira.jpg` | https://unsplash.com/photos/o6-egTrK1_s | @w_jibola | Unsplash License |
| `tenis-casual.jpg` | https://unsplash.com/photos/jVerIoX3y7c | @pixelapse | Unsplash License |
| `retalho-de-tecido-kg.jpg` | https://unsplash.com/photos/4byBtNuIyIg | @melpoole | Unsplash License |

AI-generated (3 files still in use, 640 px, pending a decision on AI photos in the demo):

| File | Source | Licence |
|---|---|---|
| `vestido-midi.jpg`, `moletom-canguru.jpg`, `bermuda-de-sarja.jpg` | AI-generated (gpt-image-2.6, via OpenBot, Dec 2026): catalog-style product photos on an off-white background, no brand or text | Free to use for this demo |
| `_unassigned/saia.jpg` | AI-generated, same batch (burgundy pleated skirt) | Free to use for this demo |

`_unassigned/saia.jpg` is kept for later: the demo catalog has no skirt. Rename it
to `<product>.jpg` and move it up if a skirt product is added to the seed.

14 products still have no photo: no acceptable real photo was found (only shots
with a visible face, a cropped garment or a busy background).
