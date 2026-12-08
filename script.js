const TAP_URL = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync";
const IMAGE_API_URL = "https://images-api.nasa.gov/search";
const CURRENT_YEAR = 2026;
const RECOMMENDATION_COUNT = 3;
const IMAGE_CANDIDATE_SCAN_COUNT = 12;
const DEFAULT_PLACEHOLDER_IMAGE = `data:image/svg+xml,${encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400">
    <defs>
      <radialGradient id="space"><stop stop-color="#172f47"/><stop offset="1" stop-color="#09131f"/></radialGradient>
      <radialGradient id="planet" cx="35%" cy="30%"><stop stop-color="#a5cadd"/><stop offset=".55" stop-color="#4f91b0"/><stop offset="1" stop-color="#17384d"/></radialGradient>
    </defs>
    <path fill="url(#space)" d="M0 0h640v400H0z"/>
    <circle cx="320" cy="200" r="115" fill="url(#planet)"/>
    <circle cx="275" cy="155" r="11" fill="#fff" opacity=".45"/>
  </svg>
`)}`;
const NON_PHOTO_TERMS = /illustrat|artist|concept|render|artwork|infographic/i;

const fallbackPlanets = [
  {
    pl_name: "Kepler-186 f",
    hostname: "Kepler-186",
    pl_rade: 1.17,
    pl_eqt: 188,
    sy_dist: 177.5,
    disc_year: 2014
  },
  {
    pl_name: "TRAPPIST-1 e",
    hostname: "TRAPPIST-1",
    pl_rade: 0.91,
    pl_eqt: 251,
    sy_dist: 12.47,
    disc_year: 2017
  },
  {
    pl_name: "Kepler-452 b",
    hostname: "Kepler-452",
    pl_rade: 1.63,
    pl_eqt: 265,
    sy_dist: 550,
    disc_year: 2015
  },
  {
    pl_name: "TOI-700 d",
    hostname: "TOI-700",
    pl_rade: 1.14,
    pl_eqt: 269,
    sy_dist: 31.1,
    disc_year: 2020
  },
  {
    pl_name: "Proxima Cen b",
    hostname: "Proxima Centauri",
    pl_rade: 1.08,
    pl_eqt: 234,
    sy_dist: 1.302,
    disc_year: 2016
  },
  {
    pl_name: "LHS 1140 b",
    hostname: "LHS 1140",
    pl_rade: 1.73,
    pl_eqt: 226,
    sy_dist: 14.99,
    disc_year: 2017
  }
];

let planets = [];
let usingFallbackData = false;

const cardContainer = document.getElementById("cardContainer");
const searchStatus = document.getElementById("searchStatus");
const resultCount = document.getElementById("resultCount");
const searchForm = document.getElementById("searchForm");
const searchButton = searchForm.querySelector(".search-button");
const resultsTitle = document.getElementById("results-title");

function asNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizePlanet(row) {
  return {
    pl_name: row.pl_name || "名称未確認の系外惑星",
    hostname: row.hostname || "主星情報なし",
    pl_rade: asNumber(row.pl_rade),
    pl_eqt: asNumber(row.pl_eqt),
    sy_dist: asNumber(row.sy_dist),
    disc_year: asNumber(row.disc_year)
  };
}

function getLayout(planet) {
  const radius = planet.pl_rade;
  if (!radius) return "1LDK";
  if (radius < 1.2) return "1R";
  if (radius < 2) return "1LDK";
  if (radius < 4) return "2LDK";
  return "maisonette";
}

function getLayoutLabel(layout) {
  return layout === "maisonette" ? "メゾネット" : layout;
}

function temperatureMatches(planet, preference) {
  if (preference === "any" || !planet.pl_eqt) return true;
  if (preference === "warm") return planet.pl_eqt >= 240 && planet.pl_eqt <= 330;
  return planet.pl_eqt >= 180 && planet.pl_eqt < 240;
}

function getDistanceText(distancePc) {
  if (!distancePc) return "距離不明";
  const lightYears = distancePc * 3.26156;
  if (lightYears < 100) return `${lightYears.toFixed(lightYears < 10 ? 1 : 0)}光年`;
  return `${Math.round(lightYears).toLocaleString("ja-JP")}光年`;
}

function getAgeText(discoveryYear) {
  if (!discoveryYear) return "築年不明";
  const age = Math.max(0, CURRENT_YEAR - discoveryYear);
  return age === 0 ? "築浅・今年発見" : `築${age}年`;
}

function getMonthlyRent(planet) {
  const name = planet.pl_name || "planet";
  let hash = 0;
  for (const character of name) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return (4 + (hash % 25)) * 10000;
}

function formatMonthlyRent(planet) {
  return `¥${getMonthlyRent(planet).toLocaleString("ja-JP")}/月`;
}

function rentMatches(planet, budget) {
  const rent = getMonthlyRent(planet);
  if (budget === "under-10") return rent < 100000;
  if (budget === "10-20") return rent >= 100000 && rent < 200000;
  if (budget === "over-20") return rent >= 200000;
  return true;
}

function makeComment(planet, layout) {
  const temperature = planet.pl_eqt;
  const radius = planet.pl_rade;
  const distance = getDistanceText(planet.sy_dist);
  const temperatureText = temperature
    ? `${temperature.toFixed(0)} K（摂氏約 ${(temperature - 273.15).toFixed(0)}℃）`
    : "気温データ未確認";
  const sizeText = radius ? `地球の約${radius.toFixed(2)}倍の広さ` : "広さの観測データなし";

  if (temperature && temperature >= 240 && temperature <= 330) {
    return `${planet.hostname} の ${distance}圏内。${sizeText}で、${temperatureText}の穏やかな環境。ハビタブルゾーン近辺の暮らしに関心のある方におすすめの${getLayoutLabel(layout)}です。`;
  }
  return `${planet.hostname} の ${distance}圏内。${sizeText}。${temperatureText}で、静かな一棟感が魅力の${getLayoutLabel(layout)}です。`;
}

function planetPalette(planet) {
  const nameSeed = [...(planet.pl_name || "planet")].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const palettes = [
    ["#a5cadd", "#4f91b0", "#17384d", "rgba(95,155,187,.35)"],
    ["#d7ad86", "#9d7153", "#503b31", "rgba(190,139,96,.35)"],
    ["#becbaf", "#718f69", "#314d3c", "rgba(130,165,120,.35)"],
    ["#d2b6c7", "#9b758e", "#50394b", "rgba(171,125,153,.35)"]
  ];
  return palettes[nameSeed % palettes.length];
}

async function fetchPlanets() {
  const query = "select top 500 pl_name,hostname,pl_rade,pl_eqt,sy_dist,disc_year from pscomppars where pl_name is not null and pl_eqt between 180 and 330";
  const url = `${TAP_URL}?query=${encodeURIComponent(query)}&format=json`;

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`NASA API returned ${response.status}`);
    const data = await response.json();
    planets = data.map(normalizePlanet).filter(planet => planet.pl_name);
    usingFallbackData = false;
  } catch (error) {
    console.warn("Exoplanet data could not be loaded:", error);
    planets = fallbackPlanets.map(normalizePlanet);
    usingFallbackData = true;
  }

  if (!planets.length) {
    planets = fallbackPlanets.map(normalizePlanet);
    usingFallbackData = true;
  }
  searchStatus.textContent = usingFallbackData ? "フォールバックデータ表示中" : "NASAデータベース接続済";
  displayRandomPlanet();
}

async function fetchPlanetImage(planet) {
  const searchTerms = [...new Set([
    planet.pl_name,
    planet.hostname,
    `${planet.hostname} Webb`,
    `${planet.hostname} Hubble`
  ].filter(Boolean))];
  let firstImage = null;

  for (const term of searchTerms) {
    const url = `${IMAGE_API_URL}?q=${encodeURIComponent(term)}&media_type=image&page_size=20`;

    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`NASA image API returned ${response.status}`);
      const data = await response.json();
      const items = data.collection?.items || [];

      for (const item of items) {
        const metadata = item.data?.[0];
        const imageUrl = item.links?.find(link => link.rel === "preview")?.href;
        if (!metadata || !imageUrl) continue;

        const text = [
          metadata.title,
          metadata.description,
          ...(Array.isArray(metadata.keywords) ? metadata.keywords : [])
        ].filter(Boolean).join(" ");
        const image = {
          imageUrl,
          title: metadata.title || "NASA Image",
          center: metadata.center || "NASA",
          isRealPhoto: !NON_PHOTO_TERMS.test(text)
        };

        if (!firstImage) firstImage = image;
        if (image.isRealPhoto) return image;
      }
    } catch (error) {
      console.warn(`NASA image search failed for "${term}":`, error);
    }
  }

  return firstImage || {
    imageUrl: DEFAULT_PLACEHOLDER_IMAGE,
    title: "画像データが見つかりませんでした",
    center: "宇宙賃貸",
    isRealPhoto: false
  };
}

function createPlaceholder(planet) {
  const [light, mid, dark, glow] = planetPalette(planet);
  const placeholder = document.createElement("div");
  placeholder.className = "planet-placeholder";
  placeholder.style.setProperty("--planet-light", light);
  placeholder.style.setProperty("--planet-mid", mid);
  placeholder.style.setProperty("--planet-dark", dark);
  placeholder.style.setProperty("--planet-glow", glow);
  placeholder.setAttribute("role", "img");
  placeholder.setAttribute("aria-label", `${planet.pl_name}の想像イメージ`);
  return placeholder;
}

async function createCard(planet, imageInfo) {
  const layout = getLayout(planet);
  const celsius = planet.pl_eqt ? `${(planet.pl_eqt - 273.15).toFixed(0)}℃` : "不明";
  const kelvin = planet.pl_eqt ? `${planet.pl_eqt.toFixed(0)} K` : "不明";
  const radius = planet.pl_rade ? `${planet.pl_rade.toFixed(2)} R⊕` : "不明";
  const rent = formatMonthlyRent(planet);

  const article = document.createElement("article");
  article.className = "property-card";

  const visual = document.createElement("div");
  visual.className = "card-visual";
  visual.append(createPlaceholder(planet));

  const layoutBadge = document.createElement("span");
  layoutBadge.className = "card-badge";
  layoutBadge.textContent = getLayoutLabel(layout);

  imageInfo = imageInfo || await fetchPlanetImage(planet);
  const sourceBadge = document.createElement("span");
  const isPlaceholder = imageInfo.imageUrl === DEFAULT_PLACEHOLDER_IMAGE;
  sourceBadge.className = `image-source-badge${isPlaceholder ? " is-placeholder" : ""}`;
  sourceBadge.textContent = isPlaceholder
    ? "🪐 画像データなし"
    : imageInfo.isRealPhoto ? "📡 観測実写データ" : "🎨 NASA公式想像図";
  visual.append(layoutBadge, sourceBadge);

  const img = document.createElement("img");
  img.className = "card-source-image";
  img.alt = imageInfo.title;
  img.title = `${imageInfo.title} — ${imageInfo.center}`;
  img.onload = () => {
    img.classList.add("is-loaded");
    visual.replaceChildren(img, layoutBadge, sourceBadge);
  };
  img.onerror = () => {
    const placeholder = createPlaceholder(planet);
    sourceBadge.classList.add("is-placeholder");
    sourceBadge.textContent = "🪐 画像を読み込めません";
    visual.replaceChildren(placeholder, layoutBadge, sourceBadge);
  };
  visual.append(img);
  img.src = imageInfo.imageUrl;

  const body = document.createElement("div");
  body.className = "card-body";
  body.innerHTML = `
    <span class="card-area">${escapeHtml(planet.hostname)} / ${escapeHtml(getDistanceText(planet.sy_dist))}</span>
    <h3 class="card-title">${escapeHtml(planet.pl_name)}</h3>
    <div class="rent-line">
      <span>賃料目安<small>月額・イメージ</small></span>
      <strong>${escapeHtml(rent)}</strong>
    </div>
    <div class="specs">
      <div class="spec"><small>広さ</small><strong>${escapeHtml(radius)}</strong></div>
      <div class="spec"><small>気温目安</small><strong>${escapeHtml(kelvin)}<br>${escapeHtml(celsius)}</strong></div>
      <div class="spec"><small>築年数</small><strong>${escapeHtml(getAgeText(planet.disc_year))}</strong></div>
    </div>
    <p class="comment">${escapeHtml(makeComment(planet, layout))}</p>
  `;

  article.append(visual, body);
  return article;
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = String(value);
  return element.innerHTML;
}

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

async function selectRecommendedPlanets(candidates) {
  const scanList = shuffle(candidates).slice(0, IMAGE_CANDIDATE_SCAN_COUNT);
  const imageInfoList = await Promise.all(scanList.map(fetchPlanetImage));
  const scanRecommendations = scanList.map((planet, index) => ({
    planet,
    imageInfo: imageInfoList[index]
  }));

  const selected = shuffle(scanRecommendations).slice(0, RECOMMENDATION_COUNT);
  const realPhotos = selected.filter(({ imageInfo }) => imageInfo.isRealPhoto);

  if (realPhotos.length > 1) {
    const nonRealCandidates = shuffle(scanRecommendations.filter(({ planet, imageInfo }) =>
      !imageInfo.isRealPhoto &&
      !selected.some(recommendation => recommendation.planet.pl_name === planet.pl_name)
    ));

    let replacementIndex = 0;
    selected.forEach((recommendation, index) => {
      if (!recommendation.imageInfo.isRealPhoto) return;
      if (index === selected.indexOf(realPhotos[0])) return;
      if (replacementIndex >= nonRealCandidates.length) return;

      selected[index] = nonRealCandidates[replacementIndex];
      replacementIndex += 1;
    });
  }

  if (!selected.some(({ imageInfo }) => imageInfo.isRealPhoto)) {
    const realPhotoCandidates = shuffle(scanRecommendations.filter(({ planet, imageInfo }) =>
      imageInfo.isRealPhoto &&
      !selected.some(recommendation => recommendation.planet.pl_name === planet.pl_name)
    ));

    if (realPhotoCandidates.length && Math.random() < 0.5) {
      const nonRealIndexes = selected
        .map((recommendation, index) => ({ recommendation, index }))
        .filter(({ recommendation }) =>
          !recommendation.imageInfo.isRealPhoto &&
          recommendation.imageInfo.imageUrl !== DEFAULT_PLACEHOLDER_IMAGE
        );
      const replacementPool = nonRealIndexes.length
        ? nonRealIndexes
        : selected.map((recommendation, index) => ({ recommendation, index }));
      const replacement = replacementPool[Math.floor(Math.random() * replacementPool.length)];
      selected[replacement.index] = realPhotoCandidates[0];
    }
  }

  return selected;
}

async function displayRandomPlanet() {
  if (!planets.length) return;

  const layout = searchForm.elements.layout.value;
  const temperature = searchForm.elements.temperature.value;
  const rentBudget = searchForm.elements.rent.value;
  let candidates = planets.filter(planet =>
    (layout === "all" || getLayout(planet) === layout) &&
    temperatureMatches(planet, temperature) &&
    rentMatches(planet, rentBudget)
  );
  if (candidates.length < RECOMMENDATION_COUNT) {
    const temperatureMatchesPlanets = planets.filter(planet =>
      temperatureMatches(planet, temperature) &&
      rentMatches(planet, rentBudget) &&
      !candidates.includes(planet)
    );
    candidates = candidates.concat(temperatureMatchesPlanets);
  }
  if (candidates.length < RECOMMENDATION_COUNT) {
    const temperatureFallback = planets.filter(planet =>
      temperatureMatches(planet, temperature) && !candidates.includes(planet)
    );
    candidates = candidates.concat(temperatureFallback);
  }
  if (candidates.length < RECOMMENDATION_COUNT) {
    candidates = candidates.concat(planets.filter(planet => !candidates.includes(planet)));
  }

  searchButton.disabled = true;

  try {
    const selected = await selectRecommendedPlanets(candidates);
    const cards = await Promise.all(
      selected.map(({ planet, imageInfo }) => createCard(planet, imageInfo))
    );
    cardContainer.innerHTML = "";
    cardContainer.append(...cards);
    resultCount.textContent = `${cards.length}件`;
  } finally {
    searchButton.disabled = false;
  }
}

searchForm.addEventListener("submit", event => {
  event.preventDefault();
  displayRandomPlanet();
  resultsTitle.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
});

fetchPlanets();
