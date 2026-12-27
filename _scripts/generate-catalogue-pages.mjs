import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createFetchIcon,
  DEFAULT_SITE_URL,
  generateCataloguePages,
} from './catalogue-pages.mjs';

const rootDir = fileURLToPath(new URL('..', import.meta.url));

function parseArgs(argv) {
  const options = { catalogue: null, siteUrl: DEFAULT_SITE_URL };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--catalogue' || argument === '--site-url') {
      const value = argv[index + 1];
      if (!value) {
        throw new Error(`Missing value for ${argument}`);
      }
      options[argument === '--catalogue' ? 'catalogue' : 'siteUrl'] = value;
      index += 1;
    } else if (argument.startsWith('--catalogue=')) {
      options.catalogue = argument.slice('--catalogue='.length);
    } else if (argument.startsWith('--site-url=')) {
      options.siteUrl = argument.slice('--site-url='.length);
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const cataloguePath = options.catalogue
    ? path.resolve(process.cwd(), options.catalogue)
    : path.join(rootDir, 'data', 'catalogue.json');
  let parsedSiteUrl;
  try {
    parsedSiteUrl = new URL(options.siteUrl);
  } catch {
    throw new Error(`Invalid --site-url: ${options.siteUrl}`);
  }
  if (parsedSiteUrl.protocol !== 'http:' && parsedSiteUrl.protocol !== 'https:') {
    throw new Error(`Invalid --site-url protocol: ${options.siteUrl}`);
  }

  const catalogue = JSON.parse(await readFile(cataloguePath, 'utf8'));
  const summary = await generateCataloguePages({
    catalogue,
    rootDir,
    siteUrl: options.siteUrl,
    fetchIcon: createFetchIcon(),
  });
  console.log(
    `Generated ${summary.pages} catalogue pages and ${summary.images} social cards for ${summary.repositories} repositories.`,
  );
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
