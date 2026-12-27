import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const DEFAULT_SITE_URL = 'https://www.azerothcore.org';
export const FALLBACK_REPO_ICON = 'https://avatars0.githubusercontent.com/u/20147732?v=4';

const CARD_WIDTH = 1200;
const CARD_HEIGHT = 630;
const CARD_BACKGROUND = '#F6F7F9';
const CARD_FONT = 'Liberation Sans, DejaVu Sans, Arial, sans-serif';
const DEFAULT_LOGO_PATH = fileURLToPath(new URL('../images/logo.png', import.meta.url));

const ICON_SIZE = 152;
const ICON_X = 100;
const ICON_Y = 100;
const NAME_X = 304;
const NAME_MAX_WIDTH = 1100 - NAME_X;
const DESCRIPTION_X = 100;
const DESCRIPTION_MAX_WIDTH = 1000;
const DESCRIPTION_FONT_SIZE = 36;
const DESCRIPTION_LINE_HEIGHT = 46;
const DESCRIPTION_FIRST_BASELINE = 308;
const DESCRIPTION_MAX_LINES = 3;

const BADGE_X = 100;
const BADGE_MAX_WIDTH = 1000;
const BADGE_TOP = 452;
const BADGE_HEIGHT = 38;
const BADGE_GAP = 12;
const BADGE_ROW_GAP = 8;
const BADGE_PADDING_X = 16;
const BADGE_FONT_SIZE = 24;

const NARROW_CHARACTERS = new Set(" ilI.,:;'!|1[](){}");
const WIDE_CHARACTERS = new Set('mwMW@%');

export function collapseWhitespace(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value).replace(/\s+/g, ' ').trim();
}

export function describeRepository(repo) {
  const description = collapseWhitespace(repo?.description);
  if (description) {
    return description;
  }

  const topics = Array.isArray(repo?.topics) ? repo.topics.map(collapseWhitespace).filter(Boolean) : [];
  const fullName = collapseWhitespace(repo?.full_name);
  const owner = collapseWhitespace(repo?.owner?.login) || collapseWhitespace(fullName.split('/')[0]) || '';
  const name = collapseWhitespace(repo?.name) || collapseWhitespace(fullName.split('/')[1]) || `repository ${repo?.id}`;
  const base = owner ? `${name} by ${owner}` : name;
  return topics.length ? `${base} — ${topics.join(', ')}` : base;
}

export function normaliseRepository(repo) {
  if (!repo || typeof repo !== 'object' || Array.isArray(repo)) {
    throw new Error('Catalogue repository entry must be an object');
  }

  const id = Number(repo.id);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Catalogue repository has an invalid id: ${JSON.stringify(repo.id)}`);
  }

  const rawFullName = collapseWhitespace(repo.full_name);
  const rawName = collapseWhitespace(repo.name);
  const [fullOwner = '', fullNamePart = ''] = rawFullName ? rawFullName.split('/') : [];
  const owner = collapseWhitespace(repo.owner?.login) || collapseWhitespace(fullOwner) || '';
  const name = rawName || collapseWhitespace(fullNamePart) || `repository ${id}`;
  const fullName = rawFullName || (owner ? `${owner}/${name}` : name);
  const topics = Array.isArray(repo.topics) ? repo.topics.map(collapseWhitespace).filter(Boolean) : [];
  const pathSegment = rawName || String(id);

  return {
    id,
    name,
    fullName,
    owner,
    topics,
    description: describeRepository({ ...repo, id, topics }),
    pathSegment,
  };
}

export function collectRepositories(catalogue) {
  if (!catalogue || typeof catalogue !== 'object' || Array.isArray(catalogue)) {
    throw new Error('Catalogue must be a JSON object');
  }
  if (!catalogue.organizations || typeof catalogue.organizations !== 'object' || Array.isArray(catalogue.organizations)) {
    throw new Error('Catalogue organizations must be an object');
  }

  const byId = new Map();
  for (const topics of Object.values(catalogue.organizations)) {
    if (!topics || typeof topics !== 'object' || Array.isArray(topics)) {
      throw new Error('Catalogue organization topics must be an object');
    }
    for (const repositories of Object.values(topics)) {
      if (!Array.isArray(repositories)) {
        throw new Error('Catalogue topic repositories must be an array');
      }
      for (const repo of repositories) {
        const normalised = normaliseRepository(repo);
        if (!byId.has(normalised.id)) {
          byId.set(normalised.id, normalised);
        }
      }
    }
  }

  return [...byId.values()].sort((left, right) => left.id - right.id);
}

export function catalogueMetadata(repo, siteUrl = DEFAULT_SITE_URL) {
  const baseUrl = String(siteUrl).replace(/\/+$/, '');
  const canonicalUrl = `${baseUrl}/catalogue/details/${repo.id}/${encodeURIComponent(repo.pathSegment)}`;
  const imageUrl = `${baseUrl}/images/catalogue/social/${repo.id}.png`;

  return {
    layout: 'catalogue',
    title: `${repo.fullName} | AzerothCore Catalogue`,
    description: repo.description,
    canonical_url: canonicalUrl,
    og_title: repo.fullName,
    og_image: imageUrl,
    og_image_alt: `${repo.fullName} — ${repo.description}`,
  };
}

export function renderFrontMatter(metadata) {
  const fields = ['layout', 'title', 'description', 'canonical_url', 'og_title', 'og_image', 'og_image_alt'];
  const lines = ['---'];
  for (const field of fields) {
    lines.push(`${field}: ${field === 'layout' ? metadata[field] : JSON.stringify(metadata[field])}`);
  }
  lines.push('---', '');
  return `${lines.join('\n')}\n`;
}

export function estimateTextWidth(text, fontSize, bold = false) {
  let units = 0;
  for (const character of String(text)) {
    const codePoint = character.codePointAt(0);
    if (character === ' ') {
      units += 0.29;
    } else if (NARROW_CHARACTERS.has(character)) {
      units += 0.33;
    } else if (WIDE_CHARACTERS.has(character)) {
      units += 0.94;
    } else if (codePoint > 0x2fff) {
      units += 1;
    } else if (/[A-Z]/.test(character)) {
      units += 0.71;
    } else if (/[0-9]/.test(character)) {
      units += 0.61;
    } else if (/[a-z]/.test(character)) {
      units += 0.56;
    } else {
      units += 0.62;
    }
  }
  return units * fontSize * (bold ? 1.06 : 1);
}

export function truncateWithEllipsis(text, maxWidth, fontSize, bold = false) {
  const clean = collapseWhitespace(text);
  if (estimateTextWidth(clean, fontSize, bold) <= maxWidth) {
    return clean;
  }

  const characters = [...clean];
  while (characters.length && estimateTextWidth(`${characters.join('')}…`, fontSize, bold) > maxWidth) {
    characters.pop();
  }
  return `${characters.join('').trimEnd()}…`;
}

export function wrapText(text, maxWidth, fontSize, maxLines, bold = false) {
  const words = collapseWhitespace(text).split(' ').filter(Boolean);
  const lines = [];
  let index = 0;

  while (index < words.length && lines.length < maxLines) {
    const lastLine = lines.length === maxLines - 1;
    const lineWords = [];
    while (index + lineWords.length < words.length) {
      const candidate = [...lineWords, words[index + lineWords.length]].join(' ');
      if (estimateTextWidth(candidate, fontSize, bold) > maxWidth) {
        break;
      }
      lineWords.push(words[index + lineWords.length]);
    }

    if (lineWords.length === 0) {
      const word = words[index];
      lines.push(truncateWithEllipsis(word, maxWidth, fontSize, bold));
      index += 1;
      if (lastLine) {
        break;
      }
      continue;
    }

    const remaining = index + lineWords.length < words.length;
    if (lastLine && remaining) {
      while (lineWords.length && estimateTextWidth(`${lineWords.join(' ')}…`, fontSize, bold) > maxWidth) {
        lineWords.pop();
      }
      if (lineWords.length) {
        lines.push(`${lineWords.join(' ')}…`);
        index += lineWords.length;
      } else {
        lines.push(truncateWithEllipsis(`${words[index]}…`, maxWidth, fontSize, bold));
        index += 1;
      }
      break;
    }

    lines.push(lineWords.join(' '));
    index += lineWords.length;
  }

  return lines;
}

function rowWidth(badges) {
  return badges.reduce((width, badge, index) => width + badge.width + (index ? BADGE_GAP : 0), 0);
}

export function layoutTopicBadges(topics, maxWidth = BADGE_MAX_WIDTH) {
  const labels = (Array.isArray(topics) ? topics : []).map(collapseWhitespace).filter(Boolean);
  if (!labels.length) {
    return [];
  }

  const maxLabelWidth = maxWidth - BADGE_PADDING_X * 2;
  const items = labels.map((label) => {
    const text = truncateWithEllipsis(label, maxLabelWidth, BADGE_FONT_SIZE);
    const width = Math.min(maxWidth, Math.round(estimateTextWidth(text, BADGE_FONT_SIZE) + BADGE_PADDING_X * 2));
    return { label: text, width };
  });

  const rows = [];
  let index = 0;
  while (index < items.length && rows.length < 2) {
    const badges = [];
    while (index < items.length) {
      const candidate = [...badges, items[index]];
      if (badges.length && rowWidth(candidate) > maxWidth) {
        break;
      }
      if (!badges.length && items[index].width > maxWidth) {
        break;
      }
      badges.push(items[index]);
      index += 1;
    }
    if (!badges.length) {
      badges.push(items[index]);
      index += 1;
    }
    rows.push({ badges, width: rowWidth(badges) });
  }

  if (index < items.length) {
    const lastRow = rows[rows.length - 1];
    let kept = rows.reduce((count, row) => count + row.badges.length, 0);
    for (;;) {
      const hidden = items.length - kept;
      const plusLabel = `+${hidden}`;
      const plusBadge = {
        label: plusLabel,
        width: Math.round(estimateTextWidth(plusLabel, BADGE_FONT_SIZE) + BADGE_PADDING_X * 2),
      };
      if (rowWidth([...lastRow.badges, plusBadge]) <= maxWidth || lastRow.badges.length === 0) {
        lastRow.badges.push(plusBadge);
        lastRow.width = rowWidth(lastRow.badges);
        break;
      }
      lastRow.badges.pop();
      kept -= 1;
      lastRow.width = rowWidth(lastRow.badges);
    }
  }

  return rows;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function renderCardSvg({ name, owner, description, topics, iconHref = null, logoHref = null }) {
  const displayName = truncateWithEllipsis(name, NAME_MAX_WIDTH, 64, true);
  const ownerText = owner ? `by ${owner}` : '';
  const displayOwner = truncateWithEllipsis(ownerText, NAME_MAX_WIDTH, 32);
  const descriptionLines = wrapText(
    description,
    DESCRIPTION_MAX_WIDTH,
    DESCRIPTION_FONT_SIZE,
    DESCRIPTION_MAX_LINES,
  );
  const badgeRows = layoutTopicBadges(topics);
  const placeholderLetter = truncateWithEllipsis([...collapseWhitespace(name)][0] || '?', 120, 64, true);
  const logoMarkup = logoHref
    ? `<image class="catalogue-logo" x="100" y="544" width="48" height="32" preserveAspectRatio="xMidYMid meet" href="${logoHref}" xlink:href="${logoHref}"/>`
    : '';
  const footerTitleX = logoHref ? 160 : 100;

  const iconMarkup = iconHref
    ? `<image x="${ICON_X}" y="${ICON_Y}" width="${ICON_SIZE}" height="${ICON_SIZE}" preserveAspectRatio="xMidYMid slice" href="${iconHref}" xlink:href="${iconHref}"/>`
    : `<rect x="${ICON_X}" y="${ICON_Y}" width="${ICON_SIZE}" height="${ICON_SIZE}" fill="#E4E7EC"/>
      <text x="${ICON_X + ICON_SIZE / 2}" y="${ICON_Y + 98}" text-anchor="middle" font-family="${CARD_FONT}" font-size="64" font-weight="700" fill="#47505D">${escapeXml(placeholderLetter)}</text>`;

  const descriptionMarkup = descriptionLines
    .map(
      (line, index) =>
        `<text x="${DESCRIPTION_X}" y="${DESCRIPTION_FIRST_BASELINE + index * DESCRIPTION_LINE_HEIGHT}" font-family="${CARD_FONT}" font-size="${DESCRIPTION_FONT_SIZE}" fill="#47505D">${escapeXml(line)}</text>`,
    )
    .join('\n      ');

  const badgeMarkup = badgeRows
    .map((row, rowIndex) => {
      const y = BADGE_TOP + rowIndex * (BADGE_HEIGHT + BADGE_ROW_GAP);
      let x = BADGE_X;
      return row.badges
        .map((badge) => {
          const markup = `<rect x="${x}" y="${y}" width="${badge.width}" height="${BADGE_HEIGHT}" rx="${BADGE_HEIGHT / 2}" fill="#FFFFFF" stroke="#E4E7EC" stroke-width="2"/>
        <text x="${x + BADGE_PADDING_X}" y="${y + 26}" font-family="${CARD_FONT}" font-size="${BADGE_FONT_SIZE}" fill="#47505D">${escapeXml(badge.label)}</text>`;
          x += badge.width + BADGE_GAP;
          return markup;
        })
        .join('\n      ');
    })
    .join('\n      ');

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">
    <defs>
      <clipPath id="icon-clip">
        <rect x="${ICON_X}" y="${ICON_Y}" width="${ICON_SIZE}" height="${ICON_SIZE}" rx="24"/>
      </clipPath>
    </defs>
    <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="${CARD_BACKGROUND}"/>
    <rect x="0" y="0" width="${CARD_WIDTH}" height="11" fill="#B4232A"/>
    <rect x="44" y="44" width="1112" height="542" rx="16" fill="#FFFFFF" stroke="#E4E7EC" stroke-width="2"/>
    <g clip-path="url(#icon-clip)">
      ${iconMarkup}
    </g>
    <text x="${NAME_X}" y="170" font-family="${CARD_FONT}" font-size="64" font-weight="700" fill="#0E1116">${escapeXml(displayName)}</text>
    ${displayOwner ? `<text x="${NAME_X}" y="222" font-family="${CARD_FONT}" font-size="32" fill="#47505D">${escapeXml(displayOwner)}</text>` : ''}
    ${descriptionMarkup}
    <g>
      ${badgeMarkup}
    </g>
    ${logoMarkup}
    <text x="${footerTitleX}" y="570" font-family="${CARD_FONT}" font-size="26" font-weight="700" fill="#B4232A">AzerothCore Catalogue</text>
    <text x="1100" y="570" text-anchor="end" font-family="${CARD_FONT}" font-size="24" fill="#47505D">www.azerothcore.org/catalogue</text>
  </svg>`;
}

async function prepareIconHref(iconBuffer) {
  if (!iconBuffer || !Buffer.isBuffer(iconBuffer) || iconBuffer.length === 0) {
    return null;
  }
  try {
    const resized = await sharp(iconBuffer)
      .resize(ICON_SIZE, ICON_SIZE, { fit: 'cover', position: 'centre' })
      .png()
      .toBuffer();
    return `data:image/png;base64,${resized.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function renderCardPng(repo, iconBuffer, logoHref = null) {
  const iconHref = await prepareIconHref(iconBuffer);
  const svg = renderCardSvg({
    name: repo.name,
    owner: repo.owner,
    description: repo.description,
    topics: repo.topics,
    iconHref,
    logoHref,
  });
  return sharp(Buffer.from(svg))
    .flatten({ background: CARD_BACKGROUND })
    .removeAlpha()
    .png()
    .toBuffer();
}

export function createFetchIcon({ fetchImpl = fetch, timeoutMs = 10_000 } = {}) {
  return async (repo) => {
    const candidateUrls = [];
    if (repo.fullName) {
      candidateUrls.push(`https://raw.githubusercontent.com/${repo.fullName}/master/icon.png`);
    }
    candidateUrls.push(FALLBACK_REPO_ICON);

    for (const url of candidateUrls) {
      try {
        const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
        if (!response.ok) {
          continue;
        }
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (!contentType.startsWith('image/')) {
          continue;
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length) {
          return buffer;
        }
      } catch {
        // Try the next icon URL, then fall back to the drawn placeholder.
      }
    }

    return null;
  };
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) {
        return;
      }
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function generateCataloguePages({
  catalogue,
  rootDir,
  siteUrl = DEFAULT_SITE_URL,
  fetchIcon = async () => null,
  concurrency = 8,
  logoPath = DEFAULT_LOGO_PATH,
}) {
  if (!rootDir) {
    throw new Error('rootDir is required');
  }

  const repositories = collectRepositories(catalogue);
  const detailsRoot = path.join(rootDir, 'catalogue', 'details');
  const socialRoot = path.join(rootDir, 'images', 'catalogue', 'social');
  const logoHref = `data:image/png;base64,${(await readFile(logoPath)).toString('base64')}`;

  await rm(detailsRoot, { recursive: true, force: true });
  await rm(socialRoot, { recursive: true, force: true });
  await mkdir(detailsRoot, { recursive: true });
  await mkdir(socialRoot, { recursive: true });

  for (const repo of repositories) {
    const metadata = catalogueMetadata(repo, siteUrl);
    const page = renderFrontMatter(metadata);
    const fileSegment = repo.pathSegment.replace(/[\\/]/g, '_');
    const repoDir = path.join(detailsRoot, String(repo.id));
    await mkdir(repoDir, { recursive: true });
    await writeFile(path.join(repoDir, `${fileSegment}.html`), page);
    if (fileSegment !== 'index') {
      await writeFile(path.join(repoDir, 'index.html'), page);
    }
  }

  await mapWithConcurrency(repositories, concurrency, async (repo) => {
    let iconBuffer = null;
    try {
      iconBuffer = await fetchIcon(repo);
    } catch {
      iconBuffer = null;
    }
    const png = await renderCardPng(repo, iconBuffer, logoHref);
    await writeFile(path.join(socialRoot, `${repo.id}.png`), png);
  });

  return {
    repositories: repositories.length,
    pages: repositories.length,
    images: repositories.length,
  };
}
