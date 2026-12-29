import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import {
  generateCataloguePages,
  layoutTopicBadges,
  renderCardSvg,
  truncateWithEllipsis,
  wrapText,
  estimateTextWidth,
} from './catalogue-pages.mjs';

let tinyPng;

before(async () => {
  tinyPng = await sharp({
    create: { width: 4, height: 4, channels: 4, background: { r: 180, g: 35, b: 42, alpha: 1 } },
  })
    .png()
    .toBuffer();
});

const playerbots = {
  id: 646926161,
  name: 'mod-playerbots',
  full_name: 'mod-playerbots/mod-playerbots',
  description: 'AzerothCore Playerbots Module',
  owner: { login: 'mod-playerbots' },
  topics: ['azerothcore-module', 'playerbots'],
};

const catalogue = {
  organizations: {
    azerothcore: {
      'azerothcore-module': [
        playerbots,
        {
          id: 2,
          name: 'mod-no-desc',
          full_name: 'owner/mod-no-desc',
          owner: { login: 'owner' },
          topics: ['azerothcore-module'],
        },
        {
          id: 3,
          name: 'mod-bare',
          full_name: 'owner/mod-bare',
        },
        {
          id: 4,
          name: 'mod-tricky',
          full_name: 'owner/mod-tricky',
          description: 'Line one\n  line\ttwo "quoted" <tag> & more',
          owner: { login: 'owner' },
          topics: ['topic "a"', '<b>'],
        },
        {
          id: 5,
          name: `mod-${'very-long-name-'.repeat(10)}`,
          full_name: `owner/mod-${'very-long-name-'.repeat(10)}`,
          description: `${'word '.repeat(120)}final`,
          owner: { login: 'owner' },
          topics: Array.from({ length: 20 }, (_, index) => `topic-${index}-${'long'.repeat((index % 3) + 1)}`),
        },
        { id: 6 },
      ],
      'azerothcore-tools': [playerbots],
    },
  },
};

function parseFrontMatter(page) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(page);
  assert.ok(match, 'page should have front matter');
  const fields = {};
  for (const line of match[1].split('\n')) {
    const separator = line.indexOf(': ');
    const key = line.slice(0, separator);
    const value = line.slice(separator + 2);
    fields[key] = key === 'layout' ? value : JSON.parse(value);
  }
  return fields;
}

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function generateFixture(options = {}, prepare) {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'catalogue-pages-'));
  if (prepare) {
    await prepare(rootDir);
  }
  const summary = await generateCataloguePages({
    catalogue,
    rootDir,
    fetchIcon: async (repo) => (repo.id === 2 || repo.id === 3 || repo.id === 6 ? null : tinyPng),
    ...options,
  });
  return { rootDir, summary };
}

describe('generateCataloguePages', () => {
  it('should write one page pair and one card per unique repository and clean stale outputs', async (t) => {
    const { rootDir, summary } = await generateFixture({}, async (root) => {
      await mkdir(path.join(root, 'catalogue', 'details', '999'), { recursive: true });
      await writeFile(path.join(root, 'catalogue', 'details', '999', 'stale.html'), 'stale');
      await mkdir(path.join(root, 'images', 'catalogue', 'social'), { recursive: true });
      await writeFile(path.join(root, 'images', 'catalogue', 'social', '999.png'), 'stale');
    });
    t.after(() => rm(rootDir, { recursive: true, force: true }));

    assert.deepEqual(summary, { repositories: 6, pages: 6, images: 6 });
    assert.equal(await exists(path.join(rootDir, 'catalogue', 'details', '999', 'stale.html')), false);
    assert.equal(await exists(path.join(rootDir, 'images', 'catalogue', 'social', '999.png')), false);

    const playerbotsDir = path.join(rootDir, 'catalogue', 'details', '646926161');
    const canonicalPage = await readFile(path.join(playerbotsDir, 'mod-playerbots.html'), 'utf8');
    const indexPage = await readFile(path.join(playerbotsDir, 'index.html'), 'utf8');
    assert.equal(canonicalPage, indexPage);
    assert.deepEqual(parseFrontMatter(canonicalPage), {
      layout: 'catalogue',
      title: 'mod-playerbots/mod-playerbots | AzerothCore Catalogue',
      description: 'AzerothCore Playerbots Module',
      canonical_url: 'https://www.azerothcore.org/catalogue/details/646926161/mod-playerbots',
      og_title: 'mod-playerbots/mod-playerbots',
      og_image: 'https://www.azerothcore.org/images/catalogue/social/646926161.png',
      og_image_alt: 'mod-playerbots/mod-playerbots — AzerothCore Playerbots Module',
    });

    const page = await readFile(path.join(rootDir, 'catalogue', 'details', '2', 'mod-no-desc.html'), 'utf8');
    assert.equal(parseFrontMatter(page).description, 'mod-no-desc by owner — azerothcore-module');
    assert.match(page, /canonical_url: "https:\/\/www\.azerothcore\.org\/catalogue\/details\/2\/mod-no-desc"/);
    assert.match(page, /og_image: "https:\/\/www\.azerothcore\.org\/images\/catalogue\/social\/2\.png"/);

    const barePage = parseFrontMatter(
      await readFile(path.join(rootDir, 'catalogue', 'details', '3', 'mod-bare.html'), 'utf8'),
    );
    assert.equal(barePage.description, 'mod-bare by owner');
    assert.equal(barePage.og_image, 'https://www.azerothcore.org/images/catalogue/social/3.png');

    const trickyPage = await readFile(path.join(rootDir, 'catalogue', 'details', '4', 'mod-tricky.html'), 'utf8');
    const trickyMetadata = parseFrontMatter(trickyPage);
    assert.equal(trickyMetadata.description, 'Line one line two "quoted" <tag> & more');
    assert.equal(trickyMetadata.og_image_alt, 'owner/mod-tricky — Line one line two "quoted" <tag> & more');
    assert.match(trickyPage, /description: "Line one line two \\"quoted\\" <tag> & more"/);

    const missingPage = parseFrontMatter(
      await readFile(path.join(rootDir, 'catalogue', 'details', '6', '6.html'), 'utf8'),
    );
    assert.equal(missingPage.title, 'repository 6 | AzerothCore Catalogue');
    assert.equal(missingPage.description, 'repository 6');
    assert.equal(missingPage.canonical_url, 'https://www.azerothcore.org/catalogue/details/6/6');
    assert.equal(await exists(path.join(rootDir, 'catalogue', 'details', '6', 'index.html')), true);

    for (const id of [646926161, 2, 3, 4, 5, 6]) {
      const imagePath = path.join(rootDir, 'images', 'catalogue', 'social', `${id}.png`);
      const metadata = await sharp(imagePath).metadata();
      assert.equal(metadata.format, 'png');
      assert.equal(metadata.width, 1200);
      assert.equal(metadata.height, 630);
      assert.equal(metadata.channels, 3);
    }
  });

  it('should use the provided site url in metadata', async (t) => {
    const { rootDir } = await generateFixture({ siteUrl: 'http://localhost:4000/' });
    t.after(() => rm(rootDir, { recursive: true, force: true }));

    const page = parseFrontMatter(
      await readFile(path.join(rootDir, 'catalogue', 'details', '646926161', 'mod-playerbots.html'), 'utf8'),
    );
    assert.equal(page.canonical_url, 'http://localhost:4000/catalogue/details/646926161/mod-playerbots');
    assert.equal(page.og_image, 'http://localhost:4000/images/catalogue/social/646926161.png');
  });

  it('should fail on a malformed catalogue', async (t) => {
    const rootDir = await mkdtemp(path.join(os.tmpdir(), 'catalogue-pages-'));
    t.after(() => rm(rootDir, { recursive: true, force: true }));

    await assert.rejects(
      generateCataloguePages({ catalogue: { organizations: { azerothcore: { module: 'nope' } } }, rootDir }),
      /must be an array/,
    );
    await assert.rejects(generateCataloguePages({ catalogue: {}, rootDir }), /organizations/);
  });
});

describe('social card layout helpers', () => {
  it('should truncate a long name to the available width', () => {
    const text = truncateWithEllipsis('mod-' + 'very-long-name-'.repeat(20), 796, 64, true);

    assert.ok(text.endsWith('…'));
    assert.ok(estimateTextWidth(text, 64, true) <= 796);
  });

  it('should wrap a description into at most three lines with an ellipsis', () => {
    const lines = wrapText('word '.repeat(200), 1000, 36, 3);

    assert.equal(lines.length, 3);
    assert.ok(lines[2].endsWith('…'));
    for (const line of lines) {
      assert.ok(estimateTextWidth(line, 36) <= 1000);
    }
  });

  it('should fit topics into at most two rows with a remainder badge', () => {
    const topics = Array.from({ length: 30 }, (_, index) => `topic-${index}-${'very'.repeat(4)}`);
    const rows = layoutTopicBadges(topics, 1000);

    assert.ok(rows.length <= 2);
    for (const row of rows) {
      const width = row.badges.reduce((sum, badge, index) => sum + badge.width + (index ? 12 : 0), 0);
      assert.ok(width <= 1000);
    }
    assert.match(rows[rows.length - 1].badges.at(-1).label, /^\+\d+$/);
  });

  it('should escape card text', () => {
    const svg = renderCardSvg({
      name: 'mod-"quoted"',
      owner: 'owner<&',
      description: 'Uses <script> & "quotes"',
      topics: ['<tag>'],
    });

    assert.ok(svg.includes('mod-&quot;quoted&quot;'));
    assert.ok(svg.includes('owner&lt;&amp;'));
    assert.ok(!svg.includes('<script>'));
    assert.ok(svg.includes('www.azerothcore.org/catalogue</text>'));
    assert.ok(!svg.includes('www.azerothcore.org/catalogue.html'));
  });

  it('should render the AzerothCore logo in the footer when provided', () => {
    const svg = renderCardSvg({
      name: 'mod-example',
      owner: 'owner',
      description: 'Example',
      topics: [],
      logoHref: 'data:image/png;base64,AAAA',
    });

    assert.ok(svg.includes('class="catalogue-logo"'));
    assert.ok(svg.includes('href="data:image/png;base64,AAAA"'));
    assert.ok(svg.includes('<text x="160" y="570"'));
  });
});
