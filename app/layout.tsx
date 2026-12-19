// app/layout.tsx — v7
// ✅ v7: <HashScroll /> — оправя линковете към котви (/#ginegar, /#faq, /#atlas...), които отвеждаха на грешно място.
// ✅ v6: (1) JSON-LD през lib/jsonld.ts (escape на '<'); (2) махнати дублиращите се
//    <meta charSet>, <meta viewport> и <meta robots> — Next.js ги генерира сам (metadata.robots
//    по-горе + автоматичен viewport) и в HTML-а излизаха по два пъти; (3) priceCurrency BGN→EUR.
//    ⚠️ НЕ Е ПИПНАТО (решение за Denny): DM Sans няма кирилица → body текстът е на системен шрифт;
//    твърденията "над 6 500 фермери" / "над 800 домакинства" в description/schema — провери, че
//    са верни и актуални, иначе ги махни.
// ✅ ПРОМЕНИ спрямо v4:
//   - КРИТИЧЕН ФИКС: и двата next/font/google извиквания искаха subsets
//     БЕЗ 'cyrillic' ('latin' за Cormorant, 'latin'+'latin-ext' за DM Sans).
//     Сайтът е 100% на български — целият текст е кирилица. Без cyrillic
//     subset, self-hosted-натият .woff2 файл физически няма нито една
//     кирилска буква в себе си → браузърът мълчаливо пада на системния
//     fallback (Georgia/Times за Cormorant, system sans за DM Sans) за
//     АБСОЛЮТНО ВСЕКИ текст на сайта. Най-видимо на Cormorant заглавията
//     (стилизиран display serif срещу плосък generic serif — драстична
//     разлика), по-малко забележимо на DM Sans body текста (generic sans
//     прилича достатъчно на DM Sans на пръв поглед).
//   - Cormorant Garamond: Google Fonts предлага cyrillic/cyrillic-ext
//     subset-и за това семейство → добавено `'cyrillic'` към subsets.
//   - DM Sans: ⚠️ Google Fonts потвърждава, че DM Sans поддържа САМО
//     "Latin Extended" — няма кирилски subset за това семейство изобщо,
//     при никаква конфигурация. Добавянето на 'cyrillic' тук би хвърлило
//     build грешка (invalid subset за фонта). Няма "фикс" за DM Sans чрез
//     subsets — единственият начин body текстът да ползва ИСТИНСКИ custom
//     шрифт с кирилица е да се смени семейството с друго, което поддържа
//     кирилица (напр. Manrope, Inter, PT Sans, Golos Text, Unbounded,
//     Montserrat — всички имат cyrillic subset в Google Fonts). Оставено
//     засега непипнато — визуална промяна на целия сайт, за решаване от
//     Denny, не нещо, което да сменя мълчаливо тук.
//   - ⚠️ ВАЖНО: добавянето на cyrillic subset за Cormorant ПРОМЕНЯ
//     build-специфичния content hash на .woff2 файла → ръчният
//     <link rel="preload"> по-долу (с хардкоднат стар хеш
//     025300517b6a8ae5) вече сочи към НЕСЪЩЕСТВУВАЩ файл след този build.
//     Това не чупи страницата (просто губиш preload оптимизацията мълчаливо),
//     но трябва да се оправи: след build/deploy, отвори DevTools → Network,
//     филтрирай по "woff2", намери НОВИЯ Cormorant 700 файл (ще е различен
//     хеш, вероятно с наставка -s.p.woff2 заради добавения subset) и смени
//     href-а в preload линка по-долу.

import type { Metadata } from 'next'
import { Suspense }      from 'react'
import { DM_Sans, Cormorant_Garamond } from 'next/font/google'
import { PageViewTracker }    from '@/components/analytics/PageViewTracker'
import { GoogleAnalytics }    from '@/components/analytics/GoogleAnalytics'
import { AffiliatePreloader } from '@/components/AffiliatePreloader'
import { HashScroll } from '@/components/client/HashScroll'
import { jsonLd } from '@/lib/jsonld'

const BASE_URL = 'https://dennyangelow.com'

// ⚠️ ФИКС (LCP contention, потвърдено от Chrome DevTools Performance trace):
//    LCP елементът на страницата е `h1.hero-title` (ТЕКСТ, не картинка!).
//    Trace-ът показа шрифтовия файл за Cormorant 700 да тръгва да се тегли
//    ~1170ms по-късно от останалите шрифтове/картинки — твърде много файлове
//    с еднакъв приоритет се борят едновременно за bandwidth на throttled
//    мрежа, а точно критичният за LCP файл чака на опашката.
//    Направени 3 неща:
//    1) Cormorant вече е ДЕКЛАРИРАН ПРЪВ (преди DM Sans) — next/font слага
//       preload <link> таговете в реда на декларация в кода, значи
//       единственият Cormorant файл вече излиза преди 7-те DM Sans файла
//       в <head>, вместо след тях.
//    2) grep из ЦЕЛИЯ проект показа var(--font-cormorant) да се ползва
//       ЕДИНСТВЕНО с font-weight:700 — тегло 600 премахнато изцяло
//       (никога не се рендва никъде).
//    3) display:'swap' (виж коментара по-долу за desktop "дебел шрифт" бъга).
// ✅ v5: 'cyrillic' добавено — виж коментара горе защо е критично за
//    българския сайт. Добавен е и 'latin-ext' (безплатно, същото семейство
//    субсет), за да покрие и редките латински диакритици, ако някога влязат.
const cormorant = Cormorant_Garamond({
  subsets:  ['latin', 'latin-ext', 'cyrillic'],
  weight:   ['700'],
  variable: '--font-cormorant',
  display:  'swap',
})

// ✅ ФИКС: next/font/google self-host-ва и preload-ва шрифтовете при build,
//    вместо синхронен <link rel="stylesheet" href="fonts.googleapis.com...">,
//    който беше render-blocking на ВСЯКА страница (виж PageSpeed Insights —
//    "Render-blocking requests", ~1650ms на мобилно). Регистрирани тук веднъж,
//    на ниво root layout — важат за целия сайт, включително produkt страниците,
//    така че AffiliateProduktClient.tsx вече не зарежда собствено копие.
//    Имената на CSS променливите (--font-dm-sans, --font-cormorant) трябва да
//    съвпадат навсякъде, където се ползва var(--font-dm-sans)/var(--font-cormorant).
// ⚠️ v5: 'cyrillic' НЕ е добавено тук — DM Sans няма такъв subset в Google
//    Fonts (потвърдено на fonts.google.com/specimen/DM+Sans — само "Latin
//    Extended"). Body текстът продължава да пада на системния sans fallback
//    за кирилица, докато не се смени семейството (виж бележката горе).
const dmSans = DM_Sans({
  subsets:  ['latin', 'latin-ext'],
  weight:   ['300', '400', '500', '600', '700', '800', '900'],
  // ⚠️ ФИКС (LCP contention): 'italic' махнат — grep из целия проект показва,
  // че font-style:italic се ползва САМО за .pk-card-desc (цитат в продуктова
  // карта, под сгъва, не е критично). С italic включен, next/font генерира
  // ДВОЕН брой .woff2 файлове (normal+italic × 7 тегла = до 14 файла),
  // всичките се борят за bandwidth в първите ~300ms на throttled мрежа.
  // Само 'normal' намалява файловете наполовина.
  style:    ['normal'],
  variable: '--font-dm-sans',
  display:  'swap',
})

// ⚠️ ФИКС (desktop "дебел шрифт" бъг): display:'optional' + ръчен fallback
//    масив по-долу causeva точно бъга, който виждаш на десктоп — шрифтът
//    "не се зарежда, вместо него зарежда дебел шрифт". С 'optional' браузърът
//    дава на шрифта само ~100ms (от кеш) да пристигне; ако не успее в тоя
//    прозорец (напр. заявката е застанала зад друг ресурс, студен кеш,
//    временна мрежова флуктуация), той изобщо НЕ прави swap за цялата тази
//    навигация — H1/logo-name/handbooks-panel-title остават трайно на
//    fallback-а (Georgia/Times New Roman, bold 700), който на много системи
//    изглежда осезаемо по-"тежък"/дебел от финия Cormorant Garamond. Това
//    може да се случи дори при PageSpeed 100, защото не е въпрос на общо
//    време за зареждане, а на тесен рендър бюджет в конкретния момент.
//    Освен това ръчният `fallback` масив ИЗКЛЮЧВА автоматичния
//    metric-matched fallback на next/font (size-adjust/ascent-override,
//    изчислени да пасват на реалните метрики на Cormorant) — точно
//    механизмът, който пази от CLS при swap.
//    Фикс: display:'swap' (както при DM Sans) + махнат ръчния fallback,
//    за да проработи автоматичният metric-matched fallback на next/font.
//    Шрифтът вече винаги ще се смени коректно, а CLS остава минимален
//    благодарение на автоматично изчислените fallback метрики.

// ── Споделени константи — промяна на 1 място, важи навсякъде ────────────────
const AUTHOR = {
  name:        'Denny Angelow',
  alternateName: 'Дени Ангелов',
  url:         BASE_URL,
  image:       'https://d1yei2z3i6k35z.cloudfront.net/4263526/687aa8144659d_504368576_24540238958894103_5234342802938640767_n.jpg',
  jobTitle:    'Агро Консултант',
  phone:       '+359876238623',
  email:       'support@dennyangelow.com',
  hours:       'Mo-Fr 09:00-17:00',
  sameAs: [
    'https://www.facebook.com/dennyangelow',
    'https://www.instagram.com/dennyangelow',
    'https://www.youtube.com/@dennyangelow',
    'https://www.tiktok.com/@dennyangelow',
  ],
} as const

// Контактна точка — реизползвана в Person и Organization schema
const CONTACT_POINT = {
  '@type':          'ContactPoint',
  telephone:         AUTHOR.phone,
  email:             AUTHOR.email,
  contactType:       'customer service',
  availableLanguage: 'Bulgarian',
  hoursAvailable:    AUTHOR.hours,
} as const

export const metadata: Metadata = {
  metadataBase: new URL(BASE_URL),

  title: {
    default:  'Denny Angelow — Домати, Краставици, Торове и Агро Наръчници',
    template: '%s | Denny Angelow',
  },

  description: 'Безплатни PDF наръчници за домати и краставици. Биостимулатори Atlas Terra, Ginegar найлон за оранжерии. Практични съвети от Дени Ангелов — агро консултант с 8+ години опит.',

  keywords: [
    'домати', 'отглеждане на домати', 'торене на домати', 'болести по домати',
    'мана по домати', 'наръчник за домати', 'домати в оранжерия',
    'краставици', 'отглеждане на краставици', 'краставици в оранжерия',
    'Atlas Terra', 'биостимулатори', 'органично торене', 'хуминови киселини',
    'Амалгерол', 'Ридомил Голд', 'фунгицид за домати',
    'оранжерия', 'найлон за оранжерия', 'Ginegar',
    'земеделие България', 'агро консултант', 'Denny Angelow',
    'безплатен агро наръчник', 'рекордна реколта', 'органично земеделие',
    'зеленчуци', 'капково напояване', 'торове за домати', 'NPK торове',
  ],

  alternates: {
    canonical:  BASE_URL,
    languages:  { 'bg-BG': BASE_URL },
  },

  openGraph: {
    title:       'Denny Angelow — Безплатни Наръчници за Домати и Краставици',
    description: 'Изтегли безплатно и научи как да отгледаш едри, здрави домати и краставици. Практични, проверени съвети от Дени Ангелов.',
    url:         BASE_URL,
    siteName:    'Denny Angelow',
    locale:      'bg_BG',
    type:        'website',
    images: [{
      url:    `${BASE_URL}/og-image.jpg`,
      width:   1200,
      height:  630,
      alt:    'Denny Angelow — Домати, Краставици и Агро Наръчници',
    }],
  },

  twitter: {
    card:        'summary_large_image',
    title:       'Denny Angelow — Безплатни Агро Наръчници',
    description: 'Домати, краставици, торене, болести, оранжерии. Изтегли безплатно.',
    images:      [`${BASE_URL}/og-image.jpg`],
    creator:     '@dennyangelow',
  },

  robots: {
    index:  true,
    follow: true,
    googleBot: {
      index:               true,
      follow:              true,
      'max-snippet':       -1,
      'max-image-preview': 'large',
      'max-video-preview': -1,
    },
  },

  authors:   [{ name: AUTHOR.name, url: BASE_URL }],
  creator:   AUTHOR.name,
  publisher: AUTHOR.name,

  icons: {
    icon: [
      { url: '/favicon.ico',       sizes: 'any',   type: 'image/x-icon' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },

  // ✅ ФИКС (favicon не работи на мобилни): Android/Chrome мобилно НЕ чете
  // 'icon'/'apple' конфигурацията по-горе за home-screen/PWA иконата —
  // взима я изключително от manifest.icons (192x192 и 512x512). Затова
  // трябва и двата android-chrome-*.png файла да са в /public, И
  // manifest-ът трябва да е линкнат тук.
  manifest: '/site.webmanifest',
}

// ─── Schemas ──────────────────────────────────────────────────────────────────

const personSchema = {
  '@context':    'https://schema.org',
  '@type':       'Person',
  name:           AUTHOR.name,
  alternateName:  AUTHOR.alternateName,
  url:            AUTHOR.url,
  image:          AUTHOR.image,
  jobTitle:       AUTHOR.jobTitle,
  description:    'Агро консултант с над 8 години опит в отглеждането на зеленчуци. Помага на домакинства и малки стопанства в България да увеличат реколтата от домати, краставици и зеленчуци с органични методи и правилно торене.',
  hasOccupation: {
    '@type':            'Occupation',
    name:                'Агро Консултант',
    occupationLocation: { '@type': 'Country', name: 'България' },
    description:         'Консултации за земеделие, торене, растителна защита и оранжерийно производство.',
    skills:              'Отглеждане на домати, краставици, торене, биостимулатори, растителна защита',
  },
  knowsAbout: [
    'Отглеждане на домати', 'Отглеждане на краставици', 'Торене на зеленчуци',
    'Биостимулатори за земеделие', 'Органично торене', 'Болести по доматите',
    'Оранжерийно производство', 'Найлон за оранжерии', 'Защита от болести по растенията',
    'Капково напояване', 'Земеделие в България', 'Биологично земеделие',
  ],
  sameAs:       AUTHOR.sameAs,
  contactPoint: CONTACT_POINT,
}

const organizationSchema = {
  '@context':  'https://schema.org',
  '@type':     'Organization',
  name:         AUTHOR.name,
  legalName:    AUTHOR.name,
  url:          BASE_URL,
  logo: {
    '@type': 'ImageObject',
    url:     `${BASE_URL}/og-image.jpg`,
    width:   1200,
    height:  630,
  },
  description:  'Безплатни агро наръчници за домати и краставици, биостимулатори Atlas Terra и Ginegar найлон. Агро консултации за фермери в България.',
  areaServed:   'BG',
  foundingDate: '2017',
  numberOfEmployees: { '@type': 'QuantitativeValue', value: 1 },
  sameAs:       AUTHOR.sameAs,   // ✅ едно място — не дублиране
  contactPoint: CONTACT_POINT,   // ✅ едно място — не дублиране
}

const serviceSchema = {
  '@context':  'https://schema.org',
  '@type':     'Service',
  name:         'Агро Консултации — Denny Angelow',
  description:  'Безплатни консултации и наръчници за отглеждане на домати, краставици, правилно торене и растителна защита.',
  provider: {
    '@type': 'Person',
    name:     AUTHOR.name,
    url:      BASE_URL,
  },
  areaServed: {
    '@type': 'Country',
    name:    'България',
  },
  serviceType:   'Агрономска консултация',
  url:            BASE_URL,
  availableChannel: {
    '@type':       'ServiceChannel',
    serviceUrl:     BASE_URL,
    servicePhone:   AUTHOR.phone,
    availableLanguage: 'Bulgarian',
  },
  offers: {
    '@type':       'Offer',
    price:          '0',
    priceCurrency: 'EUR',
    description:   'Безплатни PDF наръчници и онлайн консултации',
  },
}

const websiteSchema = {
  '@context':  'https://schema.org',
  '@type':     'WebSite',
  name:         'Denny Angelow — Агро Наръчници',
  url:          BASE_URL,
  inLanguage:  'bg-BG',
  description: 'Безплатни наръчници и съвети за домати, краставици, торене и земеделие в България.',
  publisher: {
    '@type': 'Person',
    name:    AUTHOR.name,
    url:     BASE_URL,
  },
  about: [
    { '@type': 'Thing', name: 'Домати' },
    { '@type': 'Thing', name: 'Краставици' },
    { '@type': 'Thing', name: 'Земеделие' },
    { '@type': 'Thing', name: 'Оранжерии' },
    { '@type': 'Thing', name: 'Биостимулатори' },
    { '@type': 'Thing', name: 'Органично торене' },
    { '@type': 'Thing', name: 'Atlas Terra' },
    { '@type': 'Thing', name: 'Ginegar' },
  ],
  speakable: {
    '@type':     'SpeakableSpecification',
    cssSelector: ['h1', 'h2', '.hero-desc', '[data-speakable]'],
  },
  potentialAction: {
    '@type':       'SearchAction',
    target:        `${BASE_URL}/produkti?q={search_term_string}`,
    'query-input': 'required name=search_term_string',
  },
}

// ─── Root Layout ──────────────────────────────────────────────────────────────
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // ⚠️ ФИКС (LCP root cause, потвърдено с точни данни от Performance trace):
    // LCP елементът е H1.hero-title, paint-ва се едва на 2204.7ms. Причината:
    // Cormorant Garamond файлът (025300517b6a8ae5-s.woff2) НЕ се preload-ва
    // от next/font (isLinkPreload:false), за разлика от DM Sans файловете
    // (isLinkPreload:true, тръгват на ~617ms). Cormorant се "открива" едва
    // на 1364.9ms — 746ms по-късно — през нормалния CSS parse на @font-face
    // правилото, вместо през preload hint в <head>.
    // Причина: next/font автоматично preload-ва само шрифт, чиято `.className`
    // РЕАЛНО е приложена някъде в JSX. В целия codebase се ползва само
    // `cormorant.variable` (CSS custom property) — никъде `.className` —
    // затова next/font не го засича като "използван" за auto-preload.
    // Добавяме `cormorant.className` тук, за да даде на next/font недвусмислено
    // доказателство за употреба → би трябвало да генерира preload link.
    // ⚠️ ФИКС (regression): махнат cormorant.className, който бяхме добавили
    // в опит next/font да преload-не сам Cormorant — не проработи (виж
    // коментара по-горе), но затова пък .className носи и font-weight:700,
    // приложено директно на <html> → наследяваше се от ВСЕКИ текстов
    // елемент без собствено изрично зададено тегло (описания, параграфи
    // навсякъде по сайта станаха удебелени). Реалният preload фикс е
    // ръчният <link rel="preload"> по-долу — той не зависи от .className,
    // затова спокойно махаме само .variable за двата шрифта тук.
    <html lang="bg" className={`${dmSans.variable} ${cormorant.variable}`}>
      <head>
        {/* Geo мета — локално SEO за България */}
        <meta name="geo.region"       content="BG" />
        <meta name="geo.placename"    content="България" />
        <meta name="language"         content="Bulgarian" />
        <meta name="content-language" content="bg" />

        <meta name="theme-color" content="#1b4332" />

        {/* DNS prefetch */}
        {/* ⚠️ ФИКС (LCP, потвърдено с 2 отделни trace анализа): next/font
            автоматично preload-ва DM Sans (isLinkPreload:true, тръгва ~600ms),
            но НЕ preload-ва Cormorant Garamond (isLinkPreload:false, открива
            се едва на ~1330ms — 730ms по-късно — през нормален CSS parse).
            Опитахме да "убедим" next/font с cormorant.className на <html> —
            НЕ помогна (виж 2-рия trace, все още false). Затова тук ръчен
            preload на точния файл — гарантирано работи, не зависи от
            next/font-ови heuristics.
            ⚠️ ВАЖНО за поддръжка (виж и бележката в v5 header-а): хешът в
            href-а (025300517b6a8ae5) е build-специфичен content hash,
            обвързан с избраните subsets/weight. v5 ДОБАВИ cyrillic+latin-ext
            subset-и към Cormorant → този хеш СЕ Е ПРОМЕНИЛ в новия build.
            СЛЕД deploy: DevTools → Network → филтър "woff2" → намери новия
            Cormorant 700 файл → обнови href-а тук. Докато не го направиш,
            preload-ът просто сочи в празно (тихо губиш оптимизацията —
            не чупи страницата, @font-face-ът зарежда шрифта нормално и
            без него, просто малко по-късно). */}
        <link
          rel="preload"
          href="/_next/static/media/025300517b6a8ae5-s.p.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />

        <link rel="dns-prefetch" href="https://d1yei2z3i6k35z.cloudfront.net" />
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />

        {/* ✅ Шрифтовете се self-host-ват през next/font/google (виж горе) —
            предпазната мрежа (старата <link rel="stylesheet"> заявка) е
            махната, след като homepage, produkt, produkti, products,
            naruchnik и admin панелът бяха проверени и мигрирани към
            var(--font-dm-sans)/var(--font-cormorant)/var(--font-syne)/
            var(--font-lora). Няма нужда от preconnect/dns-prefetch към
            fonts.googleapis.com/fonts.gstatic.com. */}

        {/* Schema.org: Person */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(personSchema) }}
        />
        {/* Schema.org: Organization */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(organizationSchema) }}
        />
        {/* Schema.org: Service */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(serviceSchema) }}
        />
        {/* Schema.org: WebSite */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLd(websiteSchema) }}
        />
      </head>
      <body style={{ margin: 0, padding: 0 }}>
        <GoogleAnalytics />
        <Suspense fallback={null}>
          <PageViewTracker />
        </Suspense>
        <AffiliatePreloader />
        <HashScroll />
        {/* ✅ ФИКС (Accessibility — "Document does not have a main landmark"):
            преди {children} влизаше директно в <body> без landmark таг —
            screen reader потребителите нямат бърз начин да "прескочат" до
            основното съдържание (header/nav обикновено е извън {children},
            в самите page-нива компоненти, затова тук е safe да увием
            ЦЯЛОТО {children} в <main> — HeaderClient/SiteHeader вътре в
            конкретните страници остават извън семантичен конфликт, защото
            <main> позволява само 1 инстанция на страница, а тя се рендва
            веднъж тук, на root ниво). */}
        <main>{children}</main>
      </body>
    </html>
  )
}
