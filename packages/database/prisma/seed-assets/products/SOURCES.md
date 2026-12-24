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

## Files in place (41 of 41)

| Product | Expected file | Exists |
|---|---|---|
| Camiseta Básica | `camiseta-basica.jpg` | yes |
| Camiseta Oversized | `camiseta-oversized.jpg` | yes |
| Camiseta Regata | `camiseta-regata.jpg` | yes |
| Camiseta Polo | `camiseta-polo.jpg` | yes |
| Camiseta Estampada | `camiseta-estampada.jpg` | yes |
| Baby Look | `baby-look.jpg` | yes |
| Blusa Cropped | `blusa-cropped.jpg` | yes |
| Blusa Manga Longa | `blusa-manga-longa.jpg` | yes |
| Blusa Canelada | `blusa-canelada.jpg` | yes |
| Camisa Social Feminina | `camisa-social-feminina.jpg` | yes |
| Camisa de Linho | `camisa-de-linho.jpg` | yes |
| Calça Jeans Skinny | `calca-jeans-skinny.jpg` | yes |
| Calça Jeans Reta | `calca-jeans-reta.jpg` | yes |
| Calça de Alfaiataria | `calca-de-alfaiataria.jpg` | yes |
| Calça Legging | `calca-legging.jpg` | yes |
| Short Jeans | `short-jeans.jpg` | yes |
| Bermuda de Sarja | `bermuda-de-sarja.jpg` | yes |
| Vestido Midi | `vestido-midi.jpg` | yes |
| Saia Midi | `saia-midi.jpg` | yes |
| Vestido Curto Floral | `vestido-curto-floral.jpg` | yes |
| Vestido Longo | `vestido-longo.jpg` | yes |
| Vestido Tubinho | `vestido-tubinho.jpg` | yes |
| Macacão Longo | `macacao-longo.jpg` | yes |
| Moletom Canguru | `moletom-canguru.jpg` | yes |
| Moletom com Zíper | `moletom-com-ziper.jpg` | yes |
| Jaqueta Jeans | `jaqueta-jeans.jpg` | yes |
| Casaco de Tricô | `casaco-de-trico.jpg` | yes |
| Colete Matelassê | `colete-matelasse.jpg` | yes |
| Cinto de Couro | `cinto-de-couro.jpg` | yes |
| Boné | `bone.jpg` | yes |
| Bolsa Tiracolo | `bolsa-tiracolo.jpg` | yes |
| Carteira | `carteira.jpg` | yes |
| Lenço de Seda | `lenco-de-seda.jpg` | yes |
| Meia Cano Médio | `meia-cano-medio.jpg` | yes |
| Brinco Argola | `brinco-argola.jpg` | yes |
| Colar Dourado | `colar-dourado.jpg` | yes |
| Óculos de Sol | `oculos-de-sol.jpg` | yes |
| Chapéu de Palha | `chapeu-de-palha.jpg` | yes |
| Sandália Rasteira | `sandalia-rasteira.jpg` | yes |
| Tênis Casual | `tenis-casual.jpg` | yes |
| Retalho de Tecido (kg) | `retalho-de-tecido-kg.jpg` | yes |

## Sources and licences

All 40 product photos are real photos, consulted 2026-12-24, none AI-generated.
Each was cropped or padded to 1000x1000 px and saved as JPEG under 200 KB.
Attribution is a courtesy, not required by the licence. Several garments are
shown on a model cropped so that no face is visible.

| File | Source | Author | Licence |
|---|---|---|---|
| `baby-look.jpg` | https://unsplash.com/photos/fRYiPM3mNXQ | @marylooo | Unsplash License |
| `bermuda-de-sarja.jpg` | https://unsplash.com/photos/ABHLcp7juXU | @bynikolavu | Unsplash License |
| `blusa-canelada.jpg` | https://unsplash.com/photos/KvsMHsr0Z38 | @tottoko323 | Unsplash License |
| `blusa-cropped.jpg` | https://unsplash.com/photos/yNjt6nDSQlg | @mstyazhkin | Unsplash License |
| `blusa-manga-longa.jpg` | https://unsplash.com/photos/jo_Hv1_JJSs | @bwl667 | Unsplash License |
| `bolsa-tiracolo.jpg` | https://unsplash.com/photos/hWs4qKwJkD4 | @maryamnemati | Unsplash License |
| `bone.jpg` | https://unsplash.com/photos/t8HiP3e5abg | @mediamodifier | Unsplash License |
| `brinco-argola.jpg` | https://unsplash.com/photos/leFR7Fj3J6I | @hierba | Unsplash License |
| `calca-de-alfaiataria.jpg` | https://unsplash.com/photos/rTG-AwMj08o | @enginakyurt | Unsplash License |
| `calca-jeans-reta.jpg` | https://unsplash.com/photos/nC4-PXzKZcI | @pesce | Unsplash License |
| `calca-jeans-skinny.jpg` | https://unsplash.com/photos/aO5KpUZ8bSc | @blueeyeaa | Unsplash License |
| `calca-legging.jpg` | https://unsplash.com/photos/izuoZijZ7yQ | @enginakyurt | Unsplash License |
| `camisa-de-linho.jpg` | https://unsplash.com/photos/S4f4apZd-hA | @tonnnyj | Unsplash License |
| `camisa-social-feminina.jpg` | https://unsplash.com/photos/RqYTuWkTdEs | @shivsantos | Unsplash License |
| `camiseta-basica.jpg` | https://unsplash.com/photos/4rUYuwJ2vGw | @mockupbee | Unsplash License |
| `camiseta-estampada.jpg` | https://unsplash.com/photos/pFhkBHJCuIw | @aesullivan2010 | Unsplash License |
| `camiseta-oversized.jpg` | https://unsplash.com/photos/0-xh31d5nHA | @enginakyurt | Unsplash License |
| `camiseta-polo.jpg` | https://unsplash.com/photos/WagwAh8U6LU | @blueeyeaa | Unsplash License |
| `camiseta-regata.jpg` | https://unsplash.com/photos/CNZsYXeyF2E | @anthonycamerlo | Unsplash License |
| `carteira.jpg` | https://unsplash.com/photos/vCLzqu_xpzw | @fzfte | Unsplash License |
| `casaco-de-trico.jpg` | https://unsplash.com/photos/Dy_WYJHrhO8 | @rapitaihor | Unsplash License |
| `chapeu-de-palha.jpg` | https://unsplash.com/photos/Sh1pYWLZQlM | @enginakyurt | Unsplash License |
| `cinto-de-couro.jpg` | https://unsplash.com/photos/4dnwmUzfqRY | @fashionneedles | Unsplash License |
| `colar-dourado.jpg` | https://unsplash.com/photos/aldDZePniqg | @sfhashemi | Unsplash License |
| `colete-matelasse.jpg` | https://unsplash.com/photos/AV2Hal4UGT8 | @miinrad | Unsplash License |
| `jaqueta-jeans.jpg` | https://unsplash.com/photos/LdekusMFSsA | @enginakyurt | Unsplash License |
| `lenco-de-seda.jpg` | https://unsplash.com/photos/uI8UxlC3pPM | @petermode | Unsplash License |
| `macacao-longo.jpg` | https://unsplash.com/photos/1W8epaKGscU | @enginakyurt | Unsplash License |
| `meia-cano-medio.jpg` | https://unsplash.com/photos/YHmZBuNCLvQ | @mockupgraphics | Unsplash License |
| `moletom-canguru.jpg` | https://unsplash.com/photos/ikLELWYbyxk | @camsaadat | Unsplash License |
| `moletom-com-ziper.jpg` | https://unsplash.com/photos/gCFwcwxhBlM | @moaztobok | Unsplash License |
| `oculos-de-sol.jpg` | https://unsplash.com/photos/iGlXrsB6YVw | @jespernice | Unsplash License |
| `retalho-de-tecido-kg.jpg` | https://unsplash.com/photos/4byBtNuIyIg | @melpoole | Unsplash License |
| `sandalia-rasteira.jpg` | https://unsplash.com/photos/o6-egTrK1_s | @w_jibola | Unsplash License |
| `short-jeans.jpg` | https://unsplash.com/photos/Hd4nlxLgIbA | @enginakyurt | Unsplash License |
| `tenis-casual.jpg` | https://unsplash.com/photos/jVerIoX3y7c | @pixelapse | Unsplash License |
| `vestido-curto-floral.jpg` | https://unsplash.com/photos/WwQ-qtCRMH4 | @lisaanna195 | Unsplash License |
| `vestido-longo.jpg` | https://unsplash.com/photos/DnOgzmRYFeg | @lashleyrich | Unsplash License |
| `vestido-midi.jpg` | https://unsplash.com/photos/UbrPTBBxaE8 | @enginakyurt | Unsplash License |
| `vestido-tubinho.jpg` | https://unsplash.com/photos/XsvTM2-aQ2Y | @thisismcfollis | Unsplash License |

`saia-midi.jpg` (burgundy pleated skirt) is the only AI-generated photo still in
use (gpt-image-2.6, via OpenBot, Dec 2026, 640 px). A licensed replacement is
pending. `_unassigned/saia.jpg` is the same AI image and is not read by the seed.
