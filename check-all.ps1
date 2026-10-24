# check-all.ps1 - run from the project root (the folder with package.json). READ-ONLY.
#   powershell -ExecutionPolicy Bypass -File .\check-all.ps1
# Compares your files with the exact versions I delivered / saw, by SHA-256 (CRLF vs LF is ignored).
# The report is saved to your Desktop as check-result.txt - upload that ONE file. Nothing else is needed
# unless the report lists files under "SEND ME THESE".
param([string]$Out = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'check-result.txt'))

$report = New-Object System.Collections.Generic.List[string]
function Say([string]$t, [string]$c = '') { if ($c) { Write-Host $t -ForegroundColor $c } else { Write-Host $t }; $report.Add($t) }
function Get-NormHash($path) {
  $text = [System.IO.File]::ReadAllText((Get-Item -LiteralPath $path).FullName, [System.Text.Encoding]::UTF8) -replace "`r`n", "`n"
  $sha = [System.Security.Cryptography.SHA256]::Create()
  return ([System.BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($text))) -replace '-', '').ToLower()
}
$send = New-Object System.Collections.Generic.List[string]

# A) packages v1+v2+v3 (blog) - must be exactly as delivered
$groupA = @(
  @{ P = 'app/admin/components/BlogTab.tsx'; H = 'f15050b4f22ae6980b9e6b82cd861d1b7d579ad236550d2c2fb8b5daa42d2db2' }
  @{ P = 'app/api/blog-categories/[slug]/route.ts'; H = '476453b6bbb8944ab66d37cdfa2d9d924b73f4a84dcf09ac9bb2e1648ebd56d4' }
  @{ P = 'app/api/blog-categories/route.ts'; H = 'd926c04a00ac9404b768170c6560686a54b5d447e8465708beee88a22b347d48' }
  @{ P = 'app/api/blog/[id]/route.ts'; H = '0060d5b46d6e25a7bef169685e322800102ac17303b327b4e8d361f5f0ce1b04' }
  @{ P = 'app/api/blog/route.ts'; H = 'bb2a8317ae638265ed32be00cf5d989b272f32ea47961770d083dc9deaa695b3' }
  @{ P = 'app/blog/BlogListClient.tsx'; H = '51fbe7e8d71f5d9b9d0805ac2b636e9164e6903108af54b8ab57f1819bf8ffd8' }
  @{ P = 'app/blog/[slug]/BlogPostBody.tsx'; H = 'd1e51942c46dc49ad8bd201efa051d0919103b8be2a26dda144e0b073a79f782' }
  @{ P = 'app/blog/[slug]/page.tsx'; H = '52118a4405dd1c0da3ee435db1b88e15b9fcda9795b1898c0b742b66ada86d26' }
  @{ P = 'app/blog/blog.css'; H = '68d09d0e87253de94c2a06d1a9d0b4f4a3b0c6e19d413584d59e8bb16e5e37ee' }
  @{ P = 'app/blog/page.tsx'; H = '4bc428e61eab4e7ce550825d1c6ed79d6c95ac4ca7e9c576d178b3424d7e7053' }
  @{ P = 'app/blog/rss.xml/route.ts'; H = 'f269553388fd9cb80a14bf69c5924e095c9d37cf7fe6788ceb4d97d6573f8a7c' }
  @{ P = 'components/blog/BlogHandbookEmbed.tsx'; H = 'dbec2d58c4f5a9adf72bd037dad377a9f60d3cfa6e1665529898870e61ccda66' }
  @{ P = 'components/blog/BlogHealthPanel.tsx'; H = 'db06467bff743ad852dd3574976a538653431bdf4a528b92c417c3237a6a4874' }
  @{ P = 'components/blog/CategoriesScreen.tsx'; H = '2768190eff898a57a745f87abf986b536193bba69a0b57e5b1254d8877ec9d4e' }
  @{ P = 'lib/admin-guard.ts'; H = '7bc2180ed3c9a37a388bb3525c7ac5b7be69a1c2684b0171f67273f36dac9b5b' }
  @{ P = 'lib/blog.ts'; H = '9b135cd65ec987247f3f10b6b48a581c30a6ad7128a1b5982ed92d68e132867a' }
  @{ P = 'lib/blogChecks.ts'; H = '984bf06acbe8155f99b3812c27c2e97a859301d4d1573ab010b7db1a8fda5622' }
  @{ P = 'lib/blogRichText.tsx'; H = '9e267aa852c95052d3c3d5aea43646a91b6c51af1197aaaed3b24316e3d54497' }
)
# B) files my code depends on (versions I last saw)
$groupB = @(
  @{ P = 'middleware.ts'; H = '213d8957ed53da19289c243fa543d777e588b68d9f583e9a92d817b34dd11d7c' }
  @{ P = 'app/layout.tsx'; H = 'a7c248bd620e5bd864f00ea648658734d4b0994d9ea7c3b3b144513a720d62eb' }
  @{ P = 'app/sitemap.ts'; H = '3f3492462b36b1fba53f14e0b06f59e4684b751350dc50a0e7c2522321efd99e' }
  @{ P = 'lib/admin-session.ts'; H = '7403d8a5bc155cbd56f438d49311a430425a233ccd6106480c095adc29d42b29' }
  @{ P = 'lib/supabase.ts'; H = '3e48543323cb953ac756122dee38e047ada9438b0a020177f91b86a39cc460c6' }
  @{ P = 'lib/validation.ts'; H = 'e578f9af5f60e477e33d0558766b9ef9cd33fbfcc9181f5bac6a895efbd47eb3' }
  @{ P = 'lib/settings.ts'; H = '34884a019baef07fc176f4505af66173977dd512052284a74b754b7f462b8ded' }
  @{ P = 'lib/currency.ts'; H = 'fb21eaa8511967c8761ffff9258a696dc3d473aeca699f903f68d8ecfaafac52' }
  @{ P = 'lib/trackAffiliateClick.ts'; H = '16e9c3ef2a3ecbd67d09dffa9ef591b8a55103339dc5c120ecc6441075caa0bd' }
  @{ P = 'components/blog/CategoryManager.tsx'; H = '4a25b98420c9ee0ff884a23211ffb88e57b61a1f99107894bd738c4c1c1d297a' }
  @{ P = 'components/blog/FaqAccordion.tsx'; H = 'd5122681ad4b07fd4b5bdfd45f4283719c6372b16bcc1d3ee328b85c4be9fbc4' }
  @{ P = 'components/blog/ShareBar.tsx'; H = '740571d2ccd18d035881554c1d71a18501667218b4600043b8f5c0e947743799' }
  @{ P = 'components/blog/AffiliateTrackedLink.tsx'; H = '339f90ed9d7c07bd3e45c5cabfe790f624ea10aee51ad3747d8c5361c6f20a24' }
  @{ P = 'app/blog/[slug]/BlogCategoryHub.tsx'; H = '909529ea1c04ec0af061a84d0b1c8de75a4e56cd235b6dc2e7c59c3cb013c7bb' }
)
# C) package v4 - files it replaces: BASE (not applied yet, safe) / APPLIED / DIFFERENT
$groupC = @(
  @{ P = 'app/page.tsx'; B = 'fa781f0af6886522d4a08f5679c6c8812547898530390c163fefa62bccf7441e'; N = 'c93ed6f2267436cf310f4a24d21bfd1bb50ecd85c5826726de1177723bb68332' }
  @{ P = 'app/naruchnik/[slug]/NaruchnikClient.tsx'; B = '996f69479762025a7640edeea80b697abe917f60c394a036dc05ca007d74eb0a'; N = '1098280a5e007c3e577ad130ffdf1b33bfbd709e5d61825a70702d3da483719a' }
  @{ P = 'app/produkt/[slug]/AffiliateProduktClient.tsx'; B = '7ff2abb24afaf9fb874b338656f5c282d3d8dc0570d9eb0be185952b1e88d148'; N = 'd1f842c0be3e9b0b82ad87e877f214a91abba305c61d85c326c04437e24e5d9f' }
  @{ P = 'app/products/[slug]/OwnProduktClient.tsx'; B = '3ec3d0cddae2feedcfde706dac4ae02e7b48fe2bed23955cd0557db2a05cfb49'; N = '50def30ddffc430a9a9e7c85267f099ac7002cf3a34da2a155a35b5e67b03f81' }
  @{ P = 'app/admin/components/SettingsTab.tsx'; B = '398e687a51a173f2e704e41a1195a103d16a74a358aa43872a6842f2ab89536b'; N = 'fe56586de1b5c9dc387c33b6e2f052e9fc864b2583e23617cf7509c98b103028' }
  @{ P = 'app/api/affiliate-products/[id]/route.ts'; B = '4186289e628845e8a9109ab7f094576b8e9bceeea8ffc73116a630edaf922a93'; N = 'af5435a3b0f8596c637f3f0690e0136fda9e18a84ed361e06fe3bd205b2e136c' }
)
# D) package v4 - new files
$groupD = @(
  @{ P = 'lib/followers.ts'; N = '37ef21d6312df164f89969c93dcba2dbf943ad7bceb9675c319ad262da20c501' }
  @{ P = 'app/admin/components/FollowersQuickEdit.tsx'; N = 'bedb2815c88eb8cdd2275d68707ca0b301b340f02944cd1db050b32a49473d43' }
  @{ P = 'app/api/affiliate-products/route.ts'; N = 'feb212a0333f47bf8bf29b7edc9ac20fc0738bda66e6a97fb7c5c88f4ee1cedc' }
)

Say ''
Say '== A) Blog packages v1+v2+v3 (should all be OK)'
foreach ($f in $groupA) {
  if (-not (Test-Path -LiteralPath $f.P)) { Say ("MISSING    {0}   (package v1/v2/v3 not applied?)" -f $f.P) 'Red'; continue }
  if ((Get-NormHash $f.P) -eq $f.H) { Say ("OK         {0}" -f $f.P) 'Green' }
  else { Say ("DIFFERENT  {0}" -f $f.P) 'Yellow'; $send.Add($f.P) }
}
Say ''
Say '== B) Files my code depends on (OK = unchanged since I saw them)'
foreach ($f in $groupB) {
  if (-not (Test-Path -LiteralPath $f.P)) { Say ("MISSING    {0}" -f $f.P) 'Red'; continue }
  if ((Get-NormHash $f.P) -eq $f.H) { Say ("OK         {0}" -f $f.P) 'Green' }
  else { Say ("DIFFERENT  {0}" -f $f.P) 'Yellow'; $send.Add($f.P) }
}
Say ''
Say '== C) Package v4 - files it will replace (BASE = safe to overwrite)'
foreach ($f in $groupC) {
  if (-not (Test-Path -LiteralPath $f.P)) { Say ("MISSING    {0}" -f $f.P) 'Red'; continue }
  $h = Get-NormHash $f.P
  if ($h -eq $f.B) { Say ("BASE       {0}   (not applied yet - safe to overwrite)" -f $f.P) 'Green' }
  elseif ($h -eq $f.N) { Say ("APPLIED    {0}" -f $f.P) 'Cyan' }
  else { Say ("DIFFERENT  {0}   (changed since I saw it - do NOT overwrite yet)" -f $f.P) 'Yellow'; $send.Add($f.P) }
}
Say ''
Say '== D) Package v4 - new files'
foreach ($f in $groupD) {
  if (-not (Test-Path -LiteralPath $f.P)) { Say ("NOT YET    {0}   (will be created by v4)" -f $f.P) 'Gray'; continue }
  if ((Get-NormHash $f.P) -eq $f.N) { Say ("APPLIED    {0}" -f $f.P) 'Cyan' }
  else { Say ("EXISTS    {0}   (differs from v4 - an older version, or edited)" -f $f.P) 'Gray' }
}
Say ''
Say '================ SEND ME THESE (if any) ================'
if ($send.Count -eq 0) { Say 'Nothing - all files are exactly as expected.' 'Green' }
else { $send | ForEach-Object { Say ("  " + $_) 'Yellow' } }
try {
  [IO.File]::WriteAllLines($Out, $report, (New-Object System.Text.UTF8Encoding($true)))
  Write-Host ''; Write-Host "Report saved: $Out   <-- upload this file" -ForegroundColor Cyan
} catch { Write-Host "Could not save report: $($_.Exception.Message)" -ForegroundColor Red }
