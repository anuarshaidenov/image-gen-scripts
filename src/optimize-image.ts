import sharp from "sharp";
import fs from "fs";
import path from "path";

const inputFile = process.argv[2];

if (!inputFile) {
    console.error("Usage: node optimize-image.js image.png");
    process.exit(1);
}

const sizes = [600, 1200, 2400];
const avifQuality = 55;
const webpQuality = 70;

const ext = path.extname(inputFile);
const baseName = path.basename(inputFile, ext);
const outputDir = "./dist";

if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir);
}

async function processImage() {
    const metadata = await sharp(inputFile).metadata();
    const originalWidth = metadata.width;

    const validSizes = sizes.filter((size) => size <= originalWidth);

    for (const width of validSizes) {
        await sharp(inputFile)
            .resize({ width })
            .avif({ quality: avifQuality })
            .toFile(`${outputDir}/${baseName}-${width}.avif`);

        await sharp(inputFile)
            .resize({ width })
            .webp({ quality: webpQuality })
            .toFile(`${outputDir}/${baseName}-${width}.webp`);
    }

    const avifSrcset = validSizes
        .map((w) => `${baseName}-${w}.avif ${w}w`)
        .join(",\n      ");

    const webpSrcset = validSizes
        .map((w) => `${baseName}-${w}.webp ${w}w`)
        .join(",\n      ");

    const defaultWidth = validSizes.includes(1200)
        ? 1200
        : validSizes[validSizes.length - 1];

    const html = `<picture>
  <source
    type="image/avif"
    srcset="
      ${avifSrcset}
    "
    sizes="(max-width: 768px) 90vw, ${defaultWidth}px"
  />
  <source
    type="image/webp"
    srcset="
      ${webpSrcset}
    "
    sizes="(max-width: 768px) 90vw, ${defaultWidth}px"
  />
  <img
    src="${baseName}-${defaultWidth}.webp"
    width="${metadata.width}"
    height="${metadata.height}"
    alt=""
    loading="lazy"
    decoding="async"
  />
</picture>`;

    console.log("\nGenerated <picture> markup:\n");
    console.log(html);
}

processImage();