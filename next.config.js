/** @type {import('next').NextConfig} */
// next.config.js — v9
// ✅ v9: typescript.ignoreBuildErrors махнат — `npx tsc --noEmit` минава чисто, така че билдът
//    вече спира при реална TypeScript грешка (преди ги криеше).
// ✅ v8: (1) poweredByHeader:false; (2) security headers за ЦЯЛИЯ сайт — middleware.ts ги слага
//    само на /admin и /api (matcher), публичните страници не получаваха нито един; (3) images.
//    minimumCacheTTL = 7 дни (по подразбиране 60 сек → Vercel прегенерира оптимизираните снимки
//    често и струва повече); (4) experimental.optimizePackageImports за lucide-react/recharts/
//    date-fns — по-малък клиентски бъндъл. ⚠️ typescript.ignoreBuildErrors остава true — когато
//    приключим партидите, пусни `npx tsc --noEmit`, оправи грешките и го махни.
// ✅ v6 → v7: remotePatterns + *.dennyangelow.com (за R2 custom домейн, виж по-долу)
// ✅ v4 → v5: добавен imageSizes bucket (164px) за да не скача Next/Image
//    директно на 256px за малките корици на наръчниците (HandbooksPanel).
//    Виж PageSpeed "Improve image delivery" — 50 KiB спестявания.
// www → non-www се решава от Vercel Dashboard (Domain Settings → Add www → redirect to apex)
// НЕ трябва да се прави в Next.js код когато си на Vercel

const nextConfig = {
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ['lucide-react', 'recharts', 'date-fns'],
    // /oferta чете HTML файла по време на работа — трябва да е в пакета на Vercel
    outputFileTracingIncludes: { '/oferta': ['./content/oferta.html'] },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy',        value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options',        value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy',     value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
        ],
      },
    ]
  },
  images: {
    minimumCacheTTL: 60 * 60 * 24 * 7,
    imageSizes: [16, 32, 48, 64, 96, 128, 164, 256, 384],
    // ✅ v6: deviceSizes вече е ЯВНО зададен (преди липсваше → Next ползваше
    //    default-а [640,750,828,1080,1200,1920,2048,3840]). Дупката между
    //    imageSizes max (384) и default deviceSizes min (640) означаваше,
    //    че всяко изображение с нужна ширина 385–639px скачаше директно на
    //    640px бъкет. Точно това удряше OffersShowcase snimките: displayed
    //    284×310px на мобилно × ~1.8 DPR ≈ 511px нужни → Next искаше 640px,
    //    не можеше да ъпскейлва оригинала (511×558) → сервираше го цял,
    //    двойно по-голям от нужното (виж PageSpeed "49.1 KiB Est Savings").
    //    440/500 запълват точно тази дупка.
    deviceSizes: [440, 500, 640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    remotePatterns: [
      { protocol: 'https', hostname: 'd1yei2z3i6k35z.cloudfront.net' },
      { protocol: 'https', hostname: '*.supabase.co' },
      { protocol: 'https', hostname: '*.r2.dev' },
      // ✅ v7: собствен домейн за R2 снимките (напр. cdn.dennyangelow.com).
      //    Без това next/image хвърля грешка за непозволен hostname, ако
      //    R2_PUBLIC_URL бъде сменен от pub-xxx.r2.dev на custom домейн.
      { protocol: 'https', hostname: '*.dennyangelow.com' },
    ],
  },
  env: {
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || 'https://dennyangelow.com',
  },
  eslint:     { ignoreDuringBuilds: true },

  // ❌ ПРЕМАХНАТО (v6): experimental.optimizeCss / critters.
  //    Доказано от PageSpeed network trace, че никога не е инлайн-вал
  //    homepage.css реално (продължаваше да излиза като нормален
  //    render-blocking <link>) — точно предупреждението в стария коментар
  //    ("ПРОВЕРИ след build дали реално инлайн-ва") се сбъдна. Вместо това
  //    критичният CSS вече се чете с fs.readFileSync и се инжектира ръчно
  //    като <style> директно в app/page.tsx — 100% гарантирано инлайн,
  //    без зависимост от build-time heuristic. Маха се и build dependency-то
  //    "critters", което е нестабилно в по-новите Next версии.
}

module.exports = nextConfig
