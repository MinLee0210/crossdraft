# Fonts

Inter, Space Grotesk and JetBrains Mono, under the SIL Open Font License (the `*-OFL.txt` files). They are kept here so a build never depends on Google Fonts answering.

Each file is the variable font from [google/fonts](https://github.com/google/fonts/tree/main/ofl), cut down with fontTools to the characters Google serves as `latin`, `latin-ext` and `vietnamese`, and to these weights:

| File | Weights | Other |
|---|---|---|
| `inter.woff2` | 100-900 | `opsz` fixed at 14 |
| `space-grotesk.woff2` | 500-700 | |
| `jetbrains-mono.woff2` | 400-600 | |

If you replace one, check that the Vietnamese letters (ă, ơ, ư, ạ, ế, ỹ and the rest) are still in it.
