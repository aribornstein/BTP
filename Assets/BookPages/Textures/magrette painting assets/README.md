# Between Two Pages painting textures

The pack uses the four generated storyboard illustrations and the painted object artwork fetched from the online Between Two Pages project. The project documents the illustrations’ origins in its [artwork prompts](https://github.com/aribornstein/Between-Two-Pages/blob/44e5b9e/art/prompts.md). Every PNG is a direct image crop or an explicitly marked mirror tile. The RGB values and original alpha are kept at source resolution.

- **Paintings** contains the complete spread and the two page halves.
- **Elements** contains painted object cutouts, including illustrated variants such as open gates and lit lamps.
- **Details** contains crops for individual parts, such as the apple stem, wing feathers, mirror hinge, ice cracks, and stone.
- **Repeatable materials** contains tiles made by mirroring a source patch at both axes, for surfaces such as limestone, wool, painted walls, and gravel.

Use these PNGs as color textures in sRGB. For a painted cutout, connect the image’s alpha to the material’s transparency. **Texture sheet.jpg** in each page folder is a visual index. **texture-sources.csv** records each PNG’s source URL, original pixel rectangle, dimensions, and alpha status. Coordinates are left, top, right, bottom in the original image, with the right and bottom bounds excluded.

Sources are the [online storyboard artwork at 44e5b9e](https://github.com/aribornstein/Between-Two-Pages/tree/44e5b9e/art) and the [original painted object atlases in BTP at a77244b](https://github.com/aribornstein/BTP/tree/a77244b/Jo%20-%20Book%20Template_1/Assets/BetweenTwoPages).
