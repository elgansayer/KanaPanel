import fs from 'node:fs';
import path from 'node:path';

/** Parse CLI arguments for mobile/store/capture.mjs without touching global state. */
export function parseStoreArgs(argv) {
  let outDir;
  let overwrite = false;
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--overwrite') {
      overwrite = true;
    } else if (arg === '--out') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('--out requires a directory path.');
      }
      outDir = value;
      i += 1;
    } else if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length);
      if (!value) throw new Error('--out requires a directory path.');
      outDir = value;
    } else {
      positional.push(arg);
    }
  }
  return { what: positional[0], only: positional[1], outDir, overwrite };
}

function isInsideDir(targetPath, dirPath) {
  const rel = path.relative(path.resolve(dirPath), path.resolve(targetPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * Resolve all video capture destinations inside the selected output directory.
 * Never defaults to the user's home directory, and refuses to silently overwrite
 * an existing file outside the output directory unless overwrite is explicitly enabled.
 */
export function resolveVideoOutputs({
  root,
  outDir,
  env = process.env,
  overwrite = false,
  existsSync = fs.existsSync,
}) {
  const selectedOut = outDir || env.KANAPANEL_STORE_OUTPUT || path.join(root, 'site');
  const outputDir = path.resolve(selectedOut);
  const allowOverwrite = overwrite || env.KANAPANEL_PROMO_OVERWRITE === '1';

  const vertical = path.join(outputDir, 'app.mp4');
  const poster = path.join(outputDir, 'app-video.webp');
  const wide = path.resolve(
    env.KANAPANEL_PROMO_OUTPUT
      ? env.KANAPANEL_PROMO_OUTPUT
      : path.join(outputDir, 'kanapanel-promo.mp4'),
  );
  const intermediatesDir = path.join(outputDir, '.capture-tmp');

  if (!isInsideDir(wide, outputDir) && existsSync(wide) && !allowOverwrite) {
    throw new Error(
      `Refusing to overwrite existing file outside output directory: ${wide}. `
      + 'Pass --overwrite or set KANAPANEL_PROMO_OVERWRITE=1 to replace it intentionally.',
    );
  }

  return { outputDir, vertical, poster, wide, intermediatesDir };
}
