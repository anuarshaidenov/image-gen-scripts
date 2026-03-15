#!/usr/bin/env npx tsx
import "dotenv/config";
import { GoogleGenAI } from "@google/genai";
import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline";

const ASPECT_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"] as const;
const RESOLUTIONS = ["1K", "2K", "4K"] as const;
const SUPPORTED_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

interface Args {
  prompt?: string;
  image?: string;
  aspectRatio: string;
  resolution: string;
}

function parseArgs(): Args {
  const args: Args = {
    aspectRatio: "1:1",
    resolution: "1K",
  };

  for (let i = 0; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === "--prompt" && process.argv[i + 1]) {
      args.prompt = process.argv[++i];
    } else if (arg === "--image" && process.argv[i + 1]) {
      args.image = process.argv[++i];
    } else if (arg === "--aspect-ratio" && process.argv[i + 1]) {
      args.aspectRatio = process.argv[++i]!;
    } else if (arg === "--resolution" && process.argv[i + 1]) {
      args.resolution = process.argv[++i]!;
    } else if (arg === "-h" || arg === "--help") {
      console.log(`
Usage: npm run generate [options]
       npx tsx src/generate.ts [options]

Options:
  --prompt <text>       Text prompt (e.g. "generate an image of a cat")
  --image <path>        Input image path for editing/modification
  --aspect-ratio <ratio>  One of: ${ASPECT_RATIOS.join(", ")} (default: 1:1)
  --resolution <size>     One of: ${RESOLUTIONS.join(", ")} (default: 1K)
  -h, --help            Show this help

If --prompt is omitted, you will be prompted interactively.

Examples:
  npm run generate -- --prompt "A sunset over mountains"
  npm run generate -- --prompt "Make it sepia" --image photo.jpg
  npm run generate -- --prompt "A cat" --aspect-ratio 16:9 --resolution 2K
`);
      process.exit(0);
    }
  }

  return args;
}

function askPrompt(): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question("Enter your prompt: ", (answer: string) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const mime = SUPPORTED_MIME[ext];
  if (!mime) {
    throw new Error(
      `Unsupported image format: ${ext}. Use .png, .jpg, .jpeg, or .webp`
    );
  }
  return mime;
}

function loadImageAsBase64(imagePath: string): { data: string; mimeType: string } {
  const resolved = path.resolve(imagePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Image file not found: ${resolved}`);
  }
  const buffer = fs.readFileSync(resolved);
  const mimeType = getMimeType(resolved);
  return { data: buffer.toString("base64"), mimeType };
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30) || "image";
}

function ensureGeneratedDir(): string {
  const dir = path.resolve(process.cwd(), "generated");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

async function main(): Promise<void> {
  const args = parseArgs();

  if (!ASPECT_RATIOS.includes(args.aspectRatio as (typeof ASPECT_RATIOS)[number])) {
    console.error(
      `Invalid --aspect-ratio. Must be one of: ${ASPECT_RATIOS.join(", ")}`
    );
    process.exit(1);
  }
  if (!RESOLUTIONS.includes(args.resolution as (typeof RESOLUTIONS)[number])) {
    console.error(
      `Invalid --resolution. Must be one of: ${RESOLUTIONS.join(", ")}`
    );
    process.exit(1);
  }

  let prompt = args.prompt;
  if (!prompt) {
    prompt = await askPrompt();
  }
  if (!prompt) {
    console.error("No prompt provided.");
    process.exit(1);
  }

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    console.error(
      "Missing API key. Set GEMINI_API_KEY or GOOGLE_API_KEY in your environment."
    );
    console.error("Get a key at: https://aistudio.google.com/app/apikey");
    process.exit(1);
  }

  let imageData: { data: string; mimeType: string } | null = null;
  if (args.image) {
    try {
      imageData = loadImageAsBase64(args.image);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    }
  }

  const ai = new GoogleGenAI({ apiKey });

  const contents = imageData
    ? [
      { text: prompt },
      { inlineData: { mimeType: imageData.mimeType, data: imageData.data } },
    ]
    : prompt;

  const config = {
    imageConfig: {
      aspectRatio: args.aspectRatio,
      imageSize: args.resolution,
    },
  };

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-pro-image-preview",
      contents,
      config: config as Parameters<typeof ai.models.generateContent>[0]["config"],
    });

    const candidate = response.candidates?.[0];
    if (!candidate?.content?.parts) {
      console.error("No content in API response.");
      process.exit(1);
    }

    const outDir = ensureGeneratedDir();
    const baseSlug = slugify(prompt);
    const timestamp = Date.now();
    let savedCount = 0;

    const parts = candidate.content?.parts ?? [];
    for (const part of parts) {
      const inlineData = (part as { inlineData?: { data?: string } }).inlineData;
      if (inlineData?.data) {
        const buffer = Buffer.from(inlineData.data, "base64");
        const suffix = savedCount > 0 ? `-${savedCount}` : "";
        const outPath = path.join(outDir, `${baseSlug}-${timestamp}${suffix}.png`);
        fs.writeFileSync(outPath, buffer);
        console.log(`Saved: ${outPath}`);
        savedCount++;
      }
    }

    if (savedCount === 0) {
      console.error("No image in API response. The model may have returned text only.");
      process.exit(1);
    }
  } catch (err) {
    console.error("API error:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

main();
