import type { ArtFile, Banner, BuildingView, HomeBanner, HomeType, Pack, Part, PartRule, QuickLink, Who } from './types.ts';
import type { LiveBanner } from './banner.ts';
import { PAGE_BLOCK } from './art.ts';
import { QUESTION_MAX } from './ask.ts';
import { escapeHtml as e, inline, phoneLinks, renderMarkdown, slugify } from './markdown.ts';
import { houseDrawing } from './house.ts';
import { icon, type IconName } from './icons.ts';
import { colorVars, lookAttr, lookStyle, lookSwitch } from './look.ts';

export const SOURCE_URL = 'https://github.com/Hackshaven/Porchlight';

export const WHO_LABEL: Record<Who, string> = {
  association: 'The association',
  owner: 'You, the owner',
  shared: 'Shared',
  ask: 'Ask the manager',
};

/** The header of a window too narrow for the whole menu: the name and one button. The desk's ends at 999.98px, since zooming can make a window 999.5px wide. */
const narrow = (when: string, on: string): string => `@media (${when}){${on}header.site .wrap{flex-wrap:nowrap;gap:12px;padding-top:10px;padding-bottom:10px}${on}.brandname{font-size:18px}${on}nav.main{flex:none;order:2;margin:0;padding:0;border:0}${on}nav.main .row,${on}header.site a.pill,${on}header.site .wrap>.lightswitch{display:none}${on}nav.main details{display:block}}`;

function css(pack: Pack): string {
  const f = pack.theme.fonts;
  return `
:root{${colorVars(pack.theme.colors)};
--display:${f.display};--body:${f.body}}
*{box-sizing:border-box}
body{margin:0;background:var(--surface);color:var(--ink);font:17px/1.55 var(--body)}
a{color:var(--accent)}a:hover{color:var(--ink)}a[href^="tel:"]{white-space:nowrap}
h1,h2,h3{font-family:var(--display);color:var(--brand);line-height:1.2;margin:0 0 .5em}
h1{font-size:clamp(32px,5vw,48px)}h2{font-size:28px}h3{font-size:21px}
.wrap{max-width:1160px;margin:0 auto;padding:0 24px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.skip{position:absolute;left:-999px}.skip:focus{left:8px;top:8px;background:var(--raised);padding:8px;z-index:9}
header.site{position:relative;z-index:5;background:var(--header);color:var(--on-brand);border-bottom:1px solid rgba(255,255,255,.14)}
header.site .wrap{display:flex;flex-wrap:wrap;align-items:center;gap:0 24px;padding-top:12px}
header.site a{color:var(--on-brand);text-decoration:none;font-weight:700}
header.site a:hover,header.site a[aria-current]{text-decoration:underline;text-underline-offset:6px}
.brandname{display:flex;align-items:center;gap:12px;font-family:var(--display);font-size:20px;line-height:1.2;margin-right:auto}
.brandname img{width:40px;height:40px;border-radius:8px;flex:none}
nav.main{order:3;flex-basis:100%;margin-top:12px;padding:2px 0;border-top:1px solid rgba(255,255,255,.14);font-size:15px}
nav.main .row{display:flex;flex-wrap:wrap;gap:0 28px}
nav.main a{display:inline-flex;align-items:center;min-height:44px}
nav.main details{display:none}
nav.main>details>summary{color:var(--on-brand);gap:8px;padding:0 16px 0 12px;border:1px solid var(--tint);border-radius:999px;font-size:16px}
nav.main summary::before,nav.main details:not([open])>summary>.icon+.icon,nav.main details[open]>summary>.icon:first-child{display:none}
.sheet{position:absolute;left:0;right:0;top:100%;padding:12px 24px 16px;background:var(--header);border-bottom:1px solid rgba(255,255,255,.14);box-shadow:0 12px 24px rgba(0,0,0,.3)}
.groups{columns:2;column-gap:20px}
.menu-part{break-inside:avoid;padding-bottom:12px}
.menu-part p,.menu-part ul{margin:0;padding:0;list-style:none}
.menu-part p{font-size:12px;letter-spacing:.08em;text-transform:uppercase;font-weight:700;padding:8px 0 2px}
.menu-part a{justify-content:space-between;gap:8px;width:100%}
.count{background:var(--warm);color:var(--ink);border-radius:999px;padding:0 8px;font-size:13px}
.sheet p{color:var(--tint)}
.sheet .foot{display:flex;flex-wrap:wrap;gap:0 24px;padding-top:8px;border-top:1px solid rgba(255,255,255,.14)}
.foot p{flex-basis:100%;margin:0;font-size:14px;overflow-wrap:anywhere}
nav.side{display:none}
@media (min-width:1000px){
.desk header.site .wrap,.desk footer.site .wrap{max-width:1440px}.desk header.site .wrap{padding-bottom:12px}.desk nav.main{display:none}
.desk .frame{display:grid;grid-template-columns:232px minmax(0,1fr);max-width:1440px;margin:0 auto}
.desk .page .wrap{padding:0 32px}
nav.side{display:block;align-self:start;position:sticky;top:0;max-height:100vh;overflow-y:auto;padding:24px 12px 20px;font-size:15px}
nav.side .menu-part{padding-bottom:8px}nav.side .menu-part p{padding:6px 12px 4px;color:var(--muted)}
nav.side a{display:flex;align-items:center;min-height:32px;padding:0 12px;border-radius:6px;color:var(--ink);text-decoration:none;font-weight:700}
nav.side a:hover{background:var(--tint)}nav.side a[aria-current]{background:var(--brand);color:var(--on-brand)}
nav.side .foot{margin-top:4px;padding-top:10px;border-top:1px solid var(--line)}nav.side .foot p{padding:4px 12px;color:var(--muted)}nav.side .foot p span{display:block}nav.side .away{display:none}}
@media (min-width:1000px) and (any-pointer:coarse){nav.side a{min-height:44px}}
@media print{.desk .frame{display:block}nav.side{display:none}}
.looking{position:sticky;top:0;z-index:6;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:4px 20px;padding:8px 24px;background:var(--warm);color:var(--ink)}.looking p,.looking form{margin:0}
@media (min-width:1000px){.looking~.frame nav.side{top:64px;max-height:calc(100vh - 64px)}}
@media print{.looking{position:static}.looking form{display:none}}
header.site a.pill{order:2}
header.site a.pill,.hero a.pill{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:1px solid var(--tint);border-radius:999px;font-weight:400;font-size:15px}
@media (max-width:960px){header.site .wrap{column-gap:12px}header.site a.pill{padding:0 12px}.brandname{font-size:18px}}
${narrow('max-width:820px', '')}${narrow('max-width:999.98px', '.desk ')}
.hero{position:relative;overflow:hidden;background:var(--header);color:var(--on-brand);padding:48px 0 150px}
.hero.plain{padding-bottom:64px}
.hero h1{color:var(--on-brand)}.hero p{color:var(--tint);max-width:640px}
.hero-art{position:absolute;left:0;right:0;bottom:0;width:100%;height:150px;display:block}
.quick{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0 0;padding:0;list-style:none}
.hero a.pill{color:var(--on-brand);text-decoration:none}.hero a.pill:hover{text-decoration:underline}
.ask{display:flex;flex-wrap:wrap;gap:8px;max-width:760px;margin-top:20px}
.ask input{flex:1 1 320px;min-height:52px;padding:0 16px;border:2px solid var(--on-brand);border-radius:6px;background:var(--raised);color:var(--ink);font:17px var(--body)}
::placeholder{color:var(--muted);opacity:1}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 20px;border-radius:6px;border:2px solid var(--brand);background:var(--brand);color:var(--on-brand);font:700 16px var(--body);text-decoration:none;cursor:pointer}
.btn.light{background:var(--surface);color:var(--brand);border-color:var(--surface)}
.btn.outline{background:transparent;color:var(--brand)}
a.btn:hover{color:var(--on-brand)}a.btn.light:hover,a.btn.outline:hover{color:var(--brand)}
main{padding:40px 0 64px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin:0;padding:0;list-style:none}
.tile{display:flex;flex-direction:column;gap:8px;height:100%;padding:24px;background:var(--raised);border:1px solid var(--line);border-radius:6px;color:var(--ink);text-decoration:none}
.tile:hover{border-color:var(--muted)}.tile strong{display:block;font-family:var(--display);color:var(--brand);font-size:20px}
.tile .icon{color:var(--brand)}
.tile span{color:var(--muted);font-size:15px}
.cols{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:32px;margin-top:40px}
@media (max-width:820px){.cols{grid-template-columns:1fr}}
@media (max-width:1180px){.desk .cols,.desk .edit{grid-template-columns:minmax(0,1fr)}}
.card{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:20px;margin-bottom:16px}
.callout{background:var(--warm);border-radius:6px;padding:20px;margin-bottom:16px}
.callout .label,.label{font-size:12px;letter-spacing:.08em;text-transform:uppercase;font-weight:700;color:var(--muted);margin:0 0 6px}
.contact{background:var(--tint);border-radius:6px;padding:20px}
.timeline{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:20px;list-style:none;margin:16px 0 0;padding:0}
.timeline li{border-top:3px solid var(--line);padding-top:12px}.timeline b{display:block;font-family:var(--display);font-size:26px;color:var(--brand)}
.timeline small{display:block;color:var(--muted);margin-top:4px}
.prose{max-width:780px}.prose h2{margin-top:1.6em}
.prose.page{max-width:none}.prose.page>*{max-width:780px}.prose.page>section,.prose.page>.view{max-width:none}.prose.page>:first-child{margin-top:0}
.prose figure{margin:28px 0}.prose figure img{display:block;width:100%;height:auto;border-radius:8px}
.table-wrap{overflow-x:auto;margin:16px 0}
.swatch{display:inline-block;width:1.1em;height:1.1em;border-radius:4px;border:1px solid var(--muted);vertical-align:-.2em;margin-right:.4em}
.paint-key{list-style:none;padding:0;margin:16px 0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.paint-key li{display:flex;align-items:center;gap:12px}.paint-key .swatch{width:56px;height:56px;margin:0;border-radius:8px;flex:none}
table{border-collapse:separate;border-spacing:0;width:100%;font-size:15px}
th,td{text-align:left;vertical-align:top;padding:10px 12px 10px 0;border-bottom:1px solid var(--line)}
thead th{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:8px;list-style:none;padding:0;margin:0}
.chip{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:1px solid var(--brand);border-radius:999px;color:var(--brand);background:var(--raised);text-decoration:none;font-weight:700;font-size:15px}
.chip[aria-current]{background:var(--brand);color:var(--on-brand)}
.seg{display:inline-flex;border:1px solid var(--brand);border-radius:6px;overflow:hidden;list-style:none;margin:0;padding:0}
.seg li+li{border-left:1px solid var(--brand)}
.seg a{display:inline-flex;align-items:center;min-height:44px;padding:0 20px;font-weight:700;font-size:15px;color:var(--brand);background:var(--raised);text-decoration:none}
.seg a[aria-current]{background:var(--brand);color:var(--on-brand)}
.explore{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:24px;align-items:start;margin-top:24px}
@media (max-width:900px){.explore{grid-template-columns:1fr}.explore.picked .detail{order:-1}}
h2.label,h3.label{font-family:var(--body);font-size:12px}
.panel{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:16px}
.house{display:block;width:100%;height:auto;border-radius:4px}
.house a{cursor:pointer}.house a:hover{opacity:.85}
.house a.on .shape{stroke:var(--surface);stroke-width:6;paint-order:stroke}
.house .pin{fill:#d4aa55;stroke:#22221f;stroke-width:3}
.detail{border-top:6px solid var(--brand)}
.detail h3.label{color:var(--brand);margin-top:16px}
.detail .material{background:var(--surface);border-radius:4px;padding:8px 12px}
.titlebar{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px}
.badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:13px;font-weight:700;background:var(--tint);color:var(--brand)}
.badge.owner{background:var(--warm);color:var(--ink)}.badge.ask{display:inline-block;margin:0;max-width:none;background:transparent;border:1px solid var(--line);color:var(--ink)}
footer.site{background:var(--brand);color:var(--tint);padding:28px 0;font-size:14px}
footer.site a{color:var(--on-brand)}
footer.site .wrap{display:flex;flex-wrap:wrap;gap:8px 32px;justify-content:space-between}
footer.site p{margin:0 0 8px;max-width:760px}
footer.site .door{display:inline-flex;align-items:center;min-height:44px;font-weight:700}
footer.site .doors{display:flex;flex-wrap:wrap;gap:0 24px}
mark{background:var(--warm);color:inherit}
form.stack{display:grid;gap:18px;max-width:720px}
form.stack label{display:block;font-weight:700;margin-bottom:6px}
form.stack .hint{display:block;font-weight:400;color:var(--muted);font-size:15px}
input[type=text],input[type=email],input[type=tel],select,textarea{width:100%;min-height:48px;padding:10px 12px;border:1px solid var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:17px/1.4 var(--body)}
textarea{min-height:160px;resize:vertical}
.copyable{display:flex;gap:8px}.copyable input{flex:1;min-width:0}.copyable .btn{flex:none;min-width:112px}
.copyable:has(textarea){flex-direction:column;align-items:flex-start}
@media print{.copyable .btn{display:none}}
fieldset{border:0;margin:0;padding:0;min-width:0}legend{font-weight:700;margin-bottom:6px;padding:0}
.radio,form.stack .radio{display:flex;align-items:center;gap:10px;min-height:44px;margin:0;font-weight:400}.radio input{flex:none;width:22px;height:22px;margin:0}
.problems{background:var(--warm);border-left:6px solid var(--accent);border-radius:6px;padding:16px 20px;margin-bottom:20px}
.trap{position:absolute;left:-9999px}
.pre{white-space:pre-wrap;overflow-wrap:anywhere}
.said{overflow-wrap:anywhere}.said>*{margin:0 0 10px}.said>:last-child{margin-bottom:0}.said ul{list-style:disc}.said li{margin:0 0 4px}
.events{list-style:none;margin:0 0 28px;padding:0;display:grid;gap:12px}
.events>li{background:var(--raised);border:1px solid var(--line);border-radius:6px;padding:14px 16px}
.events>li.note{background:var(--warm)}
.events .meta{font-size:14px;color:var(--muted);margin:0 0 4px}
.qa{margin:0;display:grid;gap:14px}.qa dt{font-weight:700;font-size:15px;color:var(--muted)}.qa dd{margin:2px 0 0}.qa ul{margin:0;padding-left:20px}
.facts{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;margin:0}.facts dt{font-weight:700}.facts dd{margin:0}
.due{font-weight:700}.due.late{color:var(--accent)}
input[type=file]{width:100%;min-height:48px;padding:10px 12px;border:1px dashed var(--muted);border-radius:6px;background:var(--raised);color:var(--ink);font:16px/1.4 var(--body)}
input[type=file]:disabled{background:none;color:var(--muted);cursor:not-allowed}
.files{list-style:none;margin:8px 0 24px;padding:0;display:flex;flex-wrap:wrap;gap:12px}
@media (max-width:520px){.files li{width:calc(50% - 6px)}}
.files li{width:220px;max-width:100%;font-size:14px}.files li.pdf,.files li.removed{width:auto}
.files img{display:block;width:100%;height:auto;aspect-ratio:4/3;object-fit:cover;border:1px solid var(--line);border-radius:6px;background:var(--tint)}
.files li>a{display:block;min-height:44px}.files li.pdf>a{display:inline-flex;align-items:center}.files small{display:block}.files li.pdf small{display:inline}
.files form{margin-top:6px}
.linkbox{background:var(--raised);border:2px dashed var(--brand);border-radius:6px;padding:14px 16px;font-size:15px;overflow-wrap:anywhere}
.inline-form{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.inline-form select{width:auto}
.meta{font-size:15px;color:var(--muted);margin:0 0 8px}
.hits{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:12px}.hits .card{margin:0}
.hits blockquote{margin:8px 0;padding:0 0 0 14px;border-left:4px solid var(--line)}.hits blockquote p{margin:0}
.doclist{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:16px;list-style:none;margin:0 0 32px;padding:0}
.doclist .card{margin:0}.doclist h3{margin:0 0 8px}.doclist h3 a{color:var(--brand)}.doclist p{margin:0 0 8px}
.pager{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;margin-top:24px}
nav[aria-label="Filter by document"]{margin:12px 0}
.answer{border-top:6px solid var(--brand);max-width:780px}.answer p,.answer li{font-size:18px}.answer .meta{font-size:15px}
a.cite{font-size:.75em;font-weight:700;vertical-align:super;line-height:0;padding:0 2px;text-decoration:none}
.hits li:target{outline:3px solid var(--accent);outline-offset:2px}
details>summary{display:flex;align-items:center;gap:10px;min-height:44px;font-weight:700;color:var(--brand);cursor:pointer;list-style:none}
details>summary::-webkit-details-marker{display:none}
details>summary::before{content:"";flex:none;border:5px solid transparent;border-left:8px solid;border-right:0}
details[open]>summary::before{transform:rotate(90deg)}
.hero.brand{padding:40px 0 0}
.hero.brand .wrap{position:relative;z-index:1}
.hero.brand a.pill{background:var(--header)}
.lockup{display:block;width:min(400px,78vw);height:auto;margin:0 0 28px}
.hero-banner{display:block;width:100%;height:auto;margin-top:-48px}
@media (max-width:820px){.lockup{margin-bottom:20px}.hero-banner{height:190px;object-fit:cover;object-position:var(--focus,center);margin-top:-20px}.hero-banner.rise{height:auto;min-height:240px;margin-top:-8px}}
@media (min-width:1000px){.hero-banner.rise{margin-top:max(var(--rise)*-1%,-440px)}}
.features{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;list-style:none;margin:0 0 20px;padding:0}
.feature{display:flex;flex-direction:column;height:100%;background:var(--raised);border:1px solid var(--line);border-radius:8px;overflow:hidden;color:var(--ink);text-decoration:none}
.feature:hover{border-color:var(--muted)}
.feature .media{height:190px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:var(--tint);color:var(--brand)}
.feature .media.warm{background:var(--warm);color:var(--accent)}
.feature .media img.photo{width:100%;height:100%;object-fit:cover}
.feature .media img.avatar{width:150px;height:150px}
.feature .body{padding:20px 22px 24px;display:flex;flex-direction:column;gap:6px}
.feature strong{font-family:var(--display);color:var(--brand);font-size:22px}
.feature span{color:var(--muted);font-size:15px}
.feature .go{margin-top:6px;color:var(--accent);font-weight:700}
.tiles.small{grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}
.tiles.small .tile{padding:18px}.tiles.small .tile strong{font-size:18px}
.swatches{display:flex;flex-wrap:wrap;gap:3px}
.swatches i{width:20px;height:20px;border-radius:50%;border:1px solid rgba(0,0,0,.25)}
@media (max-width:820px){.features{grid-template-columns:1fr}.feature{flex-direction:row}.feature .media{width:120px;height:auto;min-height:150px;flex:none}.feature .media img.avatar{width:84px;height:84px}.feature .media svg{width:44px;height:44px}.feature .body{padding:16px}.feature strong{font-size:19px}.feature.photo{flex-direction:column}.feature.photo .media{width:100%;height:180px;min-height:0}}
hr.rails{border:0;height:10px;border-top:2px solid var(--line);border-bottom:2px solid var(--line);margin:48px 0 40px}
hr.row{position:relative;border:0;width:282px;height:14px;margin:56px auto 48px;background:radial-gradient(circle at 7px 7px,var(--line) 6.5px,transparent 7px) 0 0/33.5px 14px}
hr.row::after{content:"";position:absolute;left:167.5px;top:0;width:14px;height:14px;border-radius:50%;background:var(--accent)}
hr.space{border:0;margin:40px 0 0}
.story{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:32px;align-items:center}
.story.single{display:block}
.story figure{margin:0}.story img{width:100%;height:auto;border-radius:8px;display:block}
.story .timeline{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
figcaption{font-size:14px;color:var(--muted);margin-top:8px}
.view{margin:40px 0 0}.view img{width:100%;height:auto;display:block}
.below{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px;margin-top:40px}.below>*{margin:0}
@media (max-width:820px){.story{grid-template-columns:1fr;gap:20px}.below{grid-template-columns:1fr}.view .scroll{overflow-x:auto;margin:0 -24px;padding:0 24px}.view .scroll img{width:1100px;max-width:none}}
.footer-sky{display:block;width:100%;height:auto;margin-bottom:-1px}
.pagehead{background:var(--header);color:var(--on-brand);padding:28px 0 0;overflow:hidden}
.pagehead .wrap{padding-bottom:28px}.pagehead.art .wrap{padding-bottom:22px}
.crumbs{font-size:15px;color:var(--tint);margin:0 0 10px}.crumbs a{color:var(--on-brand)}
.pagehead h1{color:var(--on-brand);margin:0 0 8px}
.pagehead .intro{color:var(--tint);max-width:780px;margin:0}.pagehead .intro a{color:var(--on-brand)}
.pagehead .strip{display:block;width:100%;height:150px;object-fit:cover;object-position:var(--focus,center)}
@media (max-width:820px){.pagehead .strip{height:96px}}
.viewtabs{margin:0 0 24px}.viewtabs+.explore{margin-top:0}
.explore.model{grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);grid-template-areas:"fig detail" "lists detail";grid-template-rows:auto 1fr;margin-top:0}
.explore.model .figwrap{grid-area:fig}.explore.model .detail{grid-area:detail;align-self:start}.explore.model .lists{grid-area:lists;align-self:start}
figure.model{margin:0}
.stage{position:relative;border-radius:6px;overflow:hidden;background:var(--tint)}
.stage img{display:block;width:100%;height:auto}
.pin{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;text-decoration:none;z-index:1}
.pin .n{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:50%;background:var(--brand);color:var(--on-brand);border:3px solid var(--on-brand);font:700 18px var(--body);box-shadow:0 2px 6px rgba(0,0,0,.35)}
.pin .tip{position:absolute;left:50px;white-space:nowrap;background:var(--raised);color:var(--ink);font:700 15px var(--body);padding:6px 12px;border-radius:999px;box-shadow:0 2px 8px rgba(0,0,0,.25);display:none}
@media (min-width:901px){.pin.w-left .tip{left:auto;right:50px}.pin.w-above .tip,.pin.w-below .tip{left:50%;transform:translateX(-50%)}.pin.w-above .tip,.pin.w-ne .tip,.pin.w-nw .tip{bottom:50px}.pin.w-below .tip,.pin.w-se .tip,.pin.w-sw .tip{top:50px}.pin.w-ne .tip,.pin.w-se .tip{left:0}.pin.w-nw .tip,.pin.w-sw .tip{left:auto;right:0}}
.pin:hover .tip,.pin[aria-current] .tip{display:block}
.pin:hover,.pin[aria-current]{z-index:2}
.pin[aria-current] .n{background:var(--accent);outline:4px solid var(--highlight)}
.parts{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.parts .chip{gap:10px;padding-left:6px}
.parts .chip .n{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:var(--brand);color:var(--on-brand);font-size:14px}
.parts .chip[aria-current] .n{background:var(--on-brand);color:var(--brand)}
.lists h2.label{margin-top:18px}
.chips.other .chip{border-style:dashed;font-weight:400}
.applies{background:var(--tint);border-radius:4px;padding:8px 12px;font-size:15px}
@media (max-width:900px){.explore.model{grid-template-columns:1fr;grid-template-areas:"fig" "detail" "lists";grid-template-rows:auto}.stage-wrap{margin:0 -24px}.stage{border-radius:0}.pin .n{width:34px;height:34px;font-size:15px;border-width:2px}.pin .tip{left:40px;font-size:14px}.pin.n-left .tip{left:auto;right:40px}.pin.n-above .tip,.pin.n-below .tip{left:50%;transform:translateX(-50%)}.pin.n-above .tip,.pin.n-ne .tip,.pin.n-nw .tip{bottom:40px}.pin.n-below .tip,.pin.n-se .tip,.pin.n-sw .tip{top:40px}.pin.n-ne .tip,.pin.n-se .tip{left:0}.pin.n-nw .tip,.pin.n-sw .tip{left:auto;right:0}.viewtabs .seg{display:flex}.viewtabs .seg li{flex:1}.viewtabs .seg a{width:100%;justify-content:center;text-align:center;padding:0 10px;font-size:14px;line-height:1.15;min-height:48px}}
@media (max-width:520px){.pin:hover .tip,.pin[aria-current] .tip{display:none}}
${lookStyle(pack)}`;
}

/** A heading band at the top of a page: breadcrumb, title, a short intro and the pack's page banner. */
export interface PageHead {
  title: string;
  /** HTML, already escaped. */
  intro?: string;
  /** Pages between Home and this one, as [address, name]. */
  up?: Array<[string, string]>;
  /** Keeps links to the heading working. */
  id?: string;
}

/** An <img> for a pack picture, or '' when the pack has no such picture. */
export function picture(pack: Pack, file: string | undefined, alt = '', attrs = ''): string {
  const art = file ? pack.art?.[file] : undefined;
  if (!art) return '';
  const img = (a: ArtFile, more: string) => `<img src="${e(a.src)}" alt="${e(alt)}" width="${a.width}" height="${a.height}"${more ? ` ${more}` : ''}>`;
  const night = pack.art?.[pack.theme.dark?.art?.[file!] ?? ''];
  if (!night) return img(art, attrs);
  // Both are on the page and its styles show one. A lazy picture that isn't shown isn't fetched.
  const only = (cls: string) => (attrs.includes('class="') ? attrs.replace('class="', `class="${cls} `) : `class="${cls}"${attrs ? ` ${attrs}` : ''}`) + (attrs.includes('loading=') ? '' : ' loading="lazy"');
  return img(art, only('by-day')) + img(night, only('by-night'));
}

/** The class and style that keep a banner's chosen part in view when it is cropped, and say how far it rises. */
function bannerAttrs(pack: Pack, name: string, banner: Banner & Pick<HomeBanner, 'rise'>): string {
  const art = pack.art?.[banner.file];
  // A picture that rose by more than its own height would end above the text and cut it off.
  const rise = banner.rise && art ? Math.min(banner.rise, Math.floor((art.height / art.width) * 100)) : 0;
  const vars = [banner.focus ? `--focus:${e(banner.focus)}` : '', rise ? `--rise:${rise}` : ''].filter(Boolean).join(';');
  return `class="${name}${rise ? ' rise' : ''}"${vars ? ` style="${vars}"` : ''}`;
}

export function divider(pack: Pack): string {
  return `<hr class="${pack.theme.divider ?? 'space'}">`;
}

function pageHead(pack: Pack, head: PageHead): string {
  const banner = pack.theme.art?.pageBanner;
  const up = (head.up || []).map(([href, name]) => ` <span aria-hidden="true">/</span> <a href="${e(href)}">${e(name)}</a>`).join('');
  const strip = banner ? picture(pack, banner.file, '', bannerAttrs(pack, 'strip', banner)) : '';
  return `<section class="pagehead${strip ? ' art' : ''}"><div class="wrap">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${up} <span aria-hidden="true">/</span> <span aria-current="page">${e(head.title)}</span></nav>
<h1${head.id ? ` id="${e(head.id)}"` : ''}>${e(head.title)}</h1>
${head.intro ? `<p class="intro">${head.intro}</p>` : ''}
</div>${strip}</section>`;
}

/** What `askBox` and the helper's picture beside its name look like. */
export const ASK_STYLE = `.guide{display:flex;align-items:center;gap:16px;margin:14px 0 12px}.guide h1{margin:0;font-size:clamp(38px,5vw,48px)}.guide .avatar{width:84px;height:84px}
.guide .avatar,.say .avatar{flex:none;border-radius:50%;background:var(--tint);object-fit:cover}
.one{display:flex;max-width:760px;margin:20px 0 0;padding:6px;background:var(--raised);border:2px solid var(--brand);border-radius:12px}.hero .one{border-color:var(--on-brand)}
.one:focus-within{outline:3px solid var(--highlight);outline-offset:2px}
.one input{flex:1;min-width:0;min-height:48px;padding:0 6px 0 14px;border:0;outline:0;background:none;color:var(--ink);font:18px var(--body)}
.one .btn{min-width:76px;border-radius:8px;font-size:17px}
.hero .fine{font-size:15px;margin:14px 0 0}
`;

/** The one box: a question goes to the helper, and a word or two is a search. The results are on /ask. */
export function askBox(pack: Pack, value = ''): string {
  return `<form class="one" method="get" action="/ask" role="search"><label class="sr" for="q">Ask ${e(pack.community.assistant?.name || 'the helper')}, or search</label><input id="q" name="q" type="search" maxlength="${QUESTION_MAX}" value="${e(value)}" placeholder="Ask a question or search"><button class="btn" type="submit">Ask</button></form>`;
}

/** Whether the pack has forms for people to fill in, not only for staff. */
export function hasForms(pack: Pack): boolean {
  return (pack.forms || []).some((f) => f.who !== 'staff');
}

/** Whether the pack says who looks after anything, for "Who fixes this?". */
export function hasFixes(pack: Pack): boolean {
  return Boolean(pack.maintenance?.parts?.length);
}

// A wide table scrolls sideways on a phone. Not every browser lets the arrow keys scroll a box, so one
// with nothing in it to land on gets a tab stop, named after its caption or the heading above it.
const TABLE = /<div class="(table-wrap[^"]*)">([\s\S]*?)<\/table>/g;
const CAN_FOCUS = /<(a|button|input|select|textarea|summary)\b/;
function scrollableTables(body: string): string {
  if (!body.includes('table-wrap')) return body;
  return body.replace(TABLE, (all: string, cls: string, inside: string, at: number) => {
    if (CAN_FOCUS.test(inside)) return all;
    const caption = /<caption[^>]*>([\s\S]*?)<\/caption>/.exec(inside)?.[1];
    const heading = caption ?? [...body.slice(0, at).matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/g)].pop()?.[1] ?? '';
    // Already escaped for the page, so only its tags go.
    const name = heading.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim() || 'Table';
    return `<div class="${cls}" tabindex="0" role="group" aria-label="${name}">${inside}</table>`;
  });
}

/** One page in a menu. `here` marks the page someone is at, or the one theirs is under. */
export interface MenuPage {
  href: string;
  label: string;
  here?: 'page' | 'true';
  /** How many things wait there, and the word for them: "2 waiting". */
  count?: number;
  waiting?: string;
}

export interface MenuGroup {
  /** Empty for a page that stands by itself. */
  name: string;
  pages: MenuPage[];
}

/** A menu's groups. `id` keeps the names apart when a page has the menu twice, for wide and narrow windows. */
function menuGroups(groups: MenuGroup[], id: string): string {
  return groups
    .map((g, i) => `<div class="menu-part">${g.name ? `<p id="${id}${i}">${e(g.name)}</p><ul aria-labelledby="${id}${i}">` : '<ul>'}${g.pages
      .map((p) => `<li><a href="${e(p.href)}"${p.here ? ` aria-current="${p.here}"` : ''}>${e(p.label)}${p.count ? ` <span class="count" aria-label="${p.count} ${e(p.waiting || '')}">${p.count}</span>` : ''}</a></li>`)
      .join('')}</ul></div>`)
    .join('');
}

/** A menu behind one button, for a narrow window. It opens over the page. */
const foldedMenu = (groups: MenuGroup[], foot: string): string =>
  `<details><summary class="menu-button">${icon('menu', 22)}${icon('close', 22)}Menu</summary><div class="sheet"><div class="groups">${menuGroups(groups, 'm')}</div>${foot}</div></details>`;

const TOP = /<nav class="main"[\s\S]*?<\/header>/;

/**
 * Gives a page of the staff desk the staff menu in place of the residents' one. The two share names such
 * as "Forms" that lead to different pages, so only one shows at a time. A wide window has it down the
 * side, and a narrow one behind the same button as the residents' menu. `help` is the part of the staff
 * help that is about this page.
 */
export function withStaffMenu(html: string, groups: MenuGroup[], who: string, look = '', help = '/desk/help'): string {
  const foot = `<div class="foot"><p>Signed in as <span>${e(who)}</span></p><a href="/desk/sign-out">Sign out</a><a class="away" href="${e(help)}">Help with this page</a><a class="away" href="/">Main site</a>${look}</div>`;
  return html
    .replace('<body>', '<body class="desk">')
    .replace(TOP, () => `<nav class="main" aria-label="Staff desk">${foldedMenu(groups, foot)}</nav><a class="pill page-help" href="${e(help)}">Help with this page</a><a class="pill" href="/">Main site</a></div></header>`)
    .replace('<div class="frame">', () => `<div class="frame"><nav class="side" aria-label="Staff desk">${menuGroups(groups, 's')}${foot}</nav>`);
}

/** What the way in to the staff desk is called, for a community with or without a manager. */
export const staffDoor = (pack: Pack): string => (pack.community.contacts.manager ? 'Board and manager' : 'Board');

export function layout(pack: Pack, title: string, path: string, body: string, head?: PageHead, style = ''): string {
  const c = pack.community;
  const portalUrl = c.contacts.portal?.url;
  const portalName = c.contacts.portal?.name || 'Owner portal';
  const map = pack.map?.manifest.audience === 'everyone';
  // The name at the top is the way home, so the menu doesn't spend a line on it. A narrow window has it
  // all behind one button. A wide one has the pages in a row, with the portal and "Your home" beside the name.
  const menu: Array<[string, Array<[href: string, label: string, on?: unknown, beside?: boolean]>]> = [
    ['Ask for something', [['/request', 'Send a request', true], ['/forms', 'Forms', hasForms(pack)], ['/me', 'Your home', c.signIn, true]]],
    ['Find an answer', [
      ['/faq', 'Questions', true],
      ['/ask', `Ask ${c.assistant?.name}`, pack.library && c.assistant],
      ['/explorer', 'Who fixes this?', hasFixes(pack)],
      ['/library', 'Documents', pack.library],
      ['/paint', 'Paint colors', pack.paint],
      ['/emergency', 'Emergencies', pack.safety],
    ]],
    ['Neighborhood', [['/calendar', 'Calendar', c.calendar], ['/map', 'Map', map], ['/neighbors', 'Neighbors', c.neighbors], ...(c.pages || []).map((p): [string, string, boolean] => [`/p/${p.slug}`, p.title, !p.footer]), [portalUrl || '', portalName, portalUrl, true]]],
  ];
  const groups: MenuGroup[] = menu
    .map(([name, pages]) => ({ name, pages: pages.filter(([, , on]) => on).map(([href, label]) => ({ href, label, here: href === path ? ('page' as const) : undefined })) }))
    .filter((g) => g.pages.length);
  const row = menu
    .flatMap(([, pages]) => pages.filter(([, , on, beside]) => on && !beside))
    .map(([href, label]) => `<a href="${e(href)}"${href === path ? ' aria-current="page"' : ''}>${e(label)}</a>`)
    .join('');
  const door = `<a class="door" href="/desk">${staffDoor(pack)} sign-in</a>`;
  const help = (cls = '') => `<a${cls && ` class="${cls}"`} href="/help"${path === '/help' ? ' aria-current="page"' : ''}>Help</a>`;
  const fontCss = pack.fonts ? `/fonts/${pack.fonts.css}` : pack.theme.fonts.googleFontsCss;
  const fonts = fontCss ? `<link rel="stylesheet" href="${e(fontCss)}">` : '';
  const portal = portalUrl ? ` Official notices and payments: <a href="${e(portalUrl)}">${e(c.contacts.portal?.name || portalUrl)}</a>.` : '';
  const portalPill = portalUrl ? `<a class="pill" href="${e(portalUrl)}">${e(portalName)}</a>` : '';
  // A plain link, the same for everyone, so public pages can still be cached.
  const homePill = c.signIn ? `<a class="pill" href="/me"${path === '/me' ? ' aria-current="page"' : ''}>Your home</a>` : '';
  const m = c.contacts.manager;
  const reach = m ? [m.email ? `<a href="mailto:${e(m.email)}">${e(m.email)}</a>` : '', m.phone ? `<a href="tel:${e(m.phone.replace(/[^0-9+]/g, ''))}">${e(m.phone)}</a>` : ''].filter(Boolean).join(' or ') : '';
  const contact = reach ? `<p>Questions? ${m!.name ? `Contact ${e(m!.name)}${m!.org ? `, ${e(m!.org)}` : ''}: ` : ''}${reach}</p>` : '';
  const tabIcon = pack.theme.art?.icon ? pack.art?.[pack.theme.art.icon.file] : undefined;
  const icons = [
    tabIcon ? `<link rel="icon" type="image/png" sizes="${tabIcon.width}x${tabIcon.height}" href="${e(tabIcon.src)}"><link rel="apple-touch-icon" href="${e(tabIcon.src)}">` : '',
    pack.assets?.logo ? '<link rel="icon" type="image/svg+xml" href="/logo.svg">' : '',
  ].filter(Boolean).join('');
  const look = lookSwitch(pack, body);
  const logo = pack.assets?.logo ? '<img src="/logo.svg" alt="" width="40" height="40">' : '';
  return `<!doctype html>
<html lang="en"${lookAttr(pack)}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)} · ${e(c.shortName)}</title>
${icons}${fonts}
<style>${css(pack)}${style}</style>
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header class="site"><div class="wrap"><a class="brandname" href="/">${logo}<span>${e(c.name)}</span></a><nav class="main" aria-label="Main"><div class="row">${row}</div>${foldedMenu(groups, `<div class="foot">${help()}${door}${look}</div>`)}</nav>${portalPill}${homePill}${help('pill')}${look}</div></header>
<div class="frame"><div class="page">${head ? pageHead(pack, head) : ''}${scrollableTables(body)}</div></div>
${pack.theme.art?.footer ? picture(pack, pack.theme.art.footer.file, '', 'class="footer-sky" loading="lazy"') : ''}<footer class="site"><div class="wrap"><p>${e(c.disclaimer)}${portal}</p>${contact}<p>Runs on <a href="${SOURCE_URL}">Porchlight</a>, open-source software for neighborhood associations.</p>${path.startsWith('/desk') ? '' : `<p class="doors"><a class="door" href="/help">Help</a>${c.privacy ? '<a class="door" href="/privacy">Your privacy</a>' : ''}${(c.pages || []).filter((p) => p.footer).map((p) => `<a class="door" href="/p/${e(p.slug)}">${e(p.title)}</a>`).join('')}${door}</p>`}</div></footer>
</body>
</html>`;
}

/** At the top of a form, before anyone has typed: a link to what happens with it. '' without the page. */
export const privacyLink = (pack: Pack): string => (pack.community.privacy ? ' <a class="noprint" href="/privacy">See who can read it and what we keep</a>.' : '');

/** What to do in an emergency, first. `more` goes after it, as HTML. */
export function emergencySection(pack: Pack, more = ''): string {
  return `<section class="callout" aria-labelledby="h-emerg"><p class="label">Emergency</p><h2 id="h-emerg" style="font-size:21px;color:var(--ink)">Fire, gas or injury? Call 911 first.</h2><p>${phoneLinks(pack.community.contacts.emergency)}</p>${more}</section>`;
}

/** How to reach the manager, or '' when the community has none. */
export function managerSection(pack: Pack): string {
  const m = pack.community.contacts.manager;
  return m
    ? `<section class="contact" aria-labelledby="h-contact"><h2 id="h-contact" style="font-size:21px">Questions?</h2>
<p><strong>${e(m.name || '')}</strong>${m.org ? `, ${e(m.org)}` : ''}</p>
<p>${m.email ? `<a href="mailto:${e(m.email)}">${e(m.email)}</a>` : ''}${m.phone ? `<br><a href="tel:${e(m.phone.replace(/[^0-9+]/g, ''))}">${e(m.phone)}</a>` : ''}</p>
${m.note ? `<p class="label" style="text-transform:none;letter-spacing:0">${e(m.note)}</p>` : ''}</section>`
    : '';
}

/** The same, with a link to the emergency page when there is one. */
export function emergencyFirst(pack: Pack): string {
  return emergencySection(pack, pack.safety ? '<p style="margin:0"><a href="/emergency" style="display:inline-flex;align-items:center;min-height:44px;font-weight:700">Other numbers, and how to get alerts</a></p>' : '');
}

function contactSections(pack: Pack): string {
  return emergencyFirst(pack) + managerSection(pack);
}

function timelineInner(pack: Pack): string {
  if (!pack.timeline) return '';
  const items = pack.timeline.entries
    .map((t) => `<li><b>${e(t.year)}</b>${inline(t.text)}${t.source ? `<small>Source: ${e(t.source)}</small>` : ''}</li>`)
    .join('');
  return `<h2 id="h-timeline">${e(pack.timeline.title)}</h2><ol class="timeline">${items}</ol>`;
}

export function timelineBlock(pack: Pack): string {
  if (!pack.timeline) return '';
  return `<section aria-labelledby="h-timeline">${timelineInner(pack)}</section>`;
}

/** The timeline with its picture beside it and its panorama below, for the home page. */
function storyBlock(pack: Pack): string {
  const t = pack.timeline;
  if (!t) return '';
  const pic = t.picture ? picture(pack, t.picture.file, t.picture.alt, 'loading="lazy"') : '';
  const fig = pic ? `<figure>${pic}${t.picture?.caption ? `<figcaption>${e(t.picture.caption)}</figcaption>` : ''}</figure>` : '';
  const pano = t.panorama ? picture(pack, t.panorama.file, t.panorama.alt, 'loading="lazy"') : '';
  return `<section class="story${fig ? '' : ' single'}" aria-labelledby="h-timeline">${fig}<div>${timelineInner(pack)}</div></section>
${pano ? wideFigure(pano, t.panorama?.alt || t.panorama?.caption || 'Panorama', t.panorama?.caption) : ''}`;
}

/** A very wide picture, which scrolls sideways on a phone. */
function wideFigure(img: string, label: string, caption: string | undefined): string {
  return `<figure class="view"><div class="scroll" tabindex="0" role="region" aria-label="${e(label)}">${img}</div>${caption ? `<figcaption>${e(caption)}</figcaption>` : ''}</figure>`;
}

/** A picture on a custom page. One more than three times as wide as it is tall gets the full width of the page. */
function pageFigure(pack: Pack, file: string, alt: string, caption: string | undefined): string {
  const img = picture(pack, file, alt, 'loading="lazy"');
  if (!img) return '';
  const { width, height } = pack.art![file];
  if (width > height * 3) return wideFigure(img, alt, caption);
  return `<figure>${img}${caption ? `<figcaption>${e(caption)}</figcaption>` : ''}</figure>`;
}

/**
 * The home page. `news` is what goes above its tasks, as HTML, with the styles it needs. `live` draws the
 * banner for the weather; without it the banner is the pack's picture as it is. With a `helper` to ask, the
 * box at the top is for questions too; without one it searches the published answers. `links` are the
 * suggested questions under it, when they aren't the pack's own.
 */
export function porch(pack: Pack, news = '', newsStyle = '', live?: LiveBanner, { helper = false, links }: { helper?: boolean; links?: QuickLink[] } = {}): string {
  const c = pack.community;
  const views = pack.maintenance?.views || [];
  const onTop = Boolean(helper && pack.library && c.assistant);
  // The box at the top is the way to ask, so the cards don't need one more.
  const hasAsk = Boolean(pack.library && c.assistant) && !onTop;
  // Three picture cards for the main tasks, then smaller tiles for the rest.
  const feature = (href: string, title: string, text: string, go: string, media: string, cls = '') =>
    `<li><a class="feature${cls}" href="${e(href)}">${media}<div class="body"><strong>${e(title)}</strong><span>${e(text)}</span><span class="go">${e(go)}</span></div></a></li>`;
  const viewPic = views[0] ? picture(pack, views[0].file, '', 'class="photo"') : '';
  const avatar = c.assistant?.avatar ? picture(pack, c.assistant.avatar, '', 'class="avatar"') : '';
  const answers = feature('/faq', 'Questions and answers', 'Rules, requests, meetings and dues, in plain language with sources.', 'Read the answers', `<div class="media">${icon('question', 64)}</div>`);
  const fixes = hasFixes(pack);
  const features = [
    feature('/request', 'Send a request', 'A repair, an exterior change, a records request or a question. You get a private link to follow it.', 'Start a request', `<div class="media warm">${icon('send', 64)}</div>`),
    fixes && feature(
      '/explorer',
      'Who fixes this?',
      viewPic ? 'Tap a part of a real building to see who looks after it and whether a change needs approval.' : 'Pick a part of your home to see who looks after it and whether a change needs approval.',
      viewPic ? 'Explore a building' : 'Pick a part',
      `<div class="media">${viewPic || icon('house', 64)}</div>`,
      viewPic ? ' photo' : '',
    ),
    // Without "Who fixes this?" the answers take its place beside Ask.
    hasAsk && !fixes && answers,
    hasAsk
      ? feature('/ask', `Ask ${c.assistant!.name}`, 'Type a question and get a short answer from the documents, with the page each point comes from.', 'Ask a question', `<div class="media">${avatar || icon('chat', 64)}</div>`)
      : answers,
  ].filter(Boolean).join('');
  const tiles: Array<[string, string, string, IconName | string]> = [];
  if (hasAsk && fixes) tiles.push(['/faq', 'Questions and answers', 'Rules, meetings and dues in plain language.', 'question']);
  if (hasForms(pack)) tiles.push(['/forms', 'Forms', 'Fill one in online, or print it.', 'form']);
  if (pack.library) tiles.push(['/library', 'Documents', 'Search the governing documents. Every result names its page.', 'book']);
  if (c.calendar) tiles.push(['/calendar', 'Calendar', 'Board meetings and other dates.', 'calendar']);
  if (pack.paint) {
    const chips = pack.paint.colors.filter((p) => p.hex && /^#[0-9A-Fa-f]{6}$/.test(p.hex)).slice(0, 8);
    const art = chips.length ? `<span class="swatches" aria-hidden="true">${chips.map((p) => `<i style="background:${p.hex}"></i>`).join('')}</span>` : 'brush';
    tiles.push(['/paint', 'Paint colors', 'The approved colors for each building.', art]);
  }
  if (pack.map?.manifest.audience === 'everyone') tiles.push(['/map', 'Neighborhood map', pack.map.manifest.layers.some((l) => l.places && l.audience === 'everyone') ? 'Find a home or a place, get directions, and see what is going on.' : 'A 3D map of the homes, trees, walks and more.', 'map']);
  if (pack.safety) tiles.push(['/emergency', 'Emergencies', 'Who to call, and how to hear about trouble nearby.', 'bell']);
  for (const p of c.pages || []) if (!p.footer) tiles.push([`/p/${p.slug}`, p.title, p.intro || 'More about the neighborhood.', 'book']);
  const portal = c.contacts.portal;
  if (portal?.url) tiles.push([portal.url, portal.name || 'Owner portal', portal.note || 'Dues, statements and official notices.', 'key']);
  const tileHtml = tiles
    .map(([href, t, d, i]) => `<li><a class="tile" href="${e(href)}">${i.startsWith('<') ? i : icon(i as IconName)}<strong>${e(t)}</strong><span>${e(d)}</span></a></li>`)
    .join('');
  const quick = (links ?? c.porch?.quickLinks ?? [])
    .map((q) => `<li><a class="pill" href="${e(q.href)}">${e(q.label)}</a></li>`)
    .join('');
  const ta = pack.theme.art;
  const banner = ta?.homeBanner ? picture(pack, ta.homeBanner.file, '', bannerAttrs(pack, 'hero-banner', ta.homeBanner)) : '';
  const art = banner || (pack.assets?.hero ? '<img class="hero-art" src="/hero.svg" alt="">' : '');
  const lockup = ta?.logoLarge ? picture(pack, ta.logoLarge.file, ta.logoLarge.alt ?? c.name, 'class="lockup"') : '';
  const story = storyBlock(pack);
  const helperName = e(c.assistant?.name || '');
  const top = onTop
    ? `<div class="guide">${avatar}<h1>Ask ${helperName}</h1></div>
<p>Ask in your own words, or type a word to search. Answers come from the neighborhood's own documents. No sign-in needed.</p>
${askBox(pack)}`
    : `<h1>What do you need today?</h1>
<p>Answers come from the neighborhood's own documents. No sign-in needed.</p>
<form class="ask" action="/faq" method="get" role="search"><label class="sr" for="q">Search the questions</label><input id="q" name="q" type="search" placeholder="Search rules, repairs, meetings or dues"><button class="btn light" type="submit">Search</button></form>`;
  const body = `<section class="hero${banner ? ' brand' : art ? '' : ' plain'}${live?.front ? ' wx' : ''}">${live?.back ?? ''}<div class="wrap">
${lockup}<p class="label" style="color:var(--tint)">${e(c.porch?.tagline || c.place)}</p>
${top}
${quick ? `<ul class="quick" aria-label="Common questions">${quick}</ul>` : ''}${onTop ? `<p class="fine">${helperName} is an AI helper and can be wrong. Please leave out names and addresses.</p>` : ''}
${live?.now ?? ''}</div>${live?.front || art}</section>
<main id="content"><div class="wrap">
${news}<h2>Start with a task</h2>
<ul class="features">${features}</ul>
${tileHtml ? `<ul class="tiles small">${tileHtml}</ul>` : ''}
${story ? `${divider(pack)}${story}` : ''}
<div class="below">${contactSections(pack)}</div>
</div></main>`;
  return layout(pack, 'Home', '/', body, undefined, (onTop ? ASK_STYLE : '') + (news ? newsStyle : '') + (live?.css ?? ''));
}

function ruleDetail(pack: Pack, part: Part, rule: PartRule, typeLabel: string, note = ''): string {
  const m = pack.community.contacts.manager;
  const ask = m?.email ? `<p><a href="mailto:${e(m.email)}?subject=${encodeURIComponent(`Question about: ${part.label}`)}">Not sure? Email ${e(m.name || 'the manager')}</a></p>` : '';
  return `<section class="panel detail" id="answer" aria-labelledby="h-part">
<p class="label">${e(typeLabel)}</p>
<h2 id="h-part">${e(part.label)}</h2>
<p><span class="badge ${rule.who}">${e(WHO_LABEL[rule.who])}</span></p>
<h3 class="label">Who looks after it</h3><p>${inline(rule.what)}</p>
${rule.material ? `<div class="material"><h3 class="label" style="margin-top:4px">Color or material</h3><p style="margin-top:0">${inline(rule.material)}</p></div>` : ''}
<h3 class="label">Does a change need approval?</h3><p>${inline(rule.approval)}</p>
${note}
${rule.source ? `<p class="label" style="text-transform:none;letter-spacing:0">Source: ${e(rule.source)}</p>` : ''}
<p><a class="btn" href="/request?kind=maintenance&amp;part=${e(part.id)}">Report a problem with this</a></p>
${ask}
</section>`;
}

/** Where a building view's spots link: the view, the part, and a jump to the answer. */
function viewHref(view: BuildingView, partId: string): string {
  return `/explorer?view=${e(view.id)}&amp;part=${e(partId)}#answer`;
}

/** Beside the spot, or above or below it: centered, or running right (ne, se) or left (nw, sw) from it. */
type TipSide = 'right' | 'left' | 'above' | 'below' | 'ne' | 'nw' | 'se' | 'sw';
const TIP_SIDES: TipSide[] = ['right', 'left', 'above', 'below', 'ne', 'nw', 'se', 'sw'];

/**
 * Which side of each numbered spot its label goes on, so the label stays inside the picture and covers as few
 * other spots as it can. Worked out for a picture `width` px wide with spots `spot` px across; labels are
 * estimated from their length (`em` px per letter). The first side in TIP_SIDES wins a tie.
 */
export function tipSides(spots: { x: number; y: number; label: string }[], aspect: number, width: number, spot: number, em: number): TipSide[] {
  const height = width * aspect;
  const gap = spot / 2 + 6;
  const tipH = em * 2.1;
  return spots.map((s, i) => {
    const cx = (s.x / 100) * width;
    const cy = (s.y / 100) * height;
    const w = s.label.length * em * 0.52 + 24;
    const r = spot / 2;
    const boxes: Record<TipSide, [number, number, number, number]> = {
      right: [cx + gap, cy - tipH / 2, cx + gap + w, cy + tipH / 2],
      left: [cx - gap - w, cy - tipH / 2, cx - gap, cy + tipH / 2],
      above: [cx - w / 2, cy - gap - tipH, cx + w / 2, cy - gap],
      below: [cx - w / 2, cy + gap, cx + w / 2, cy + gap + tipH],
      ne: [cx - r, cy - gap - tipH, cx - r + w, cy - gap],
      nw: [cx + r - w, cy - gap - tipH, cx + r, cy - gap],
      se: [cx - r, cy + gap, cx - r + w, cy + gap + tipH],
      sw: [cx + r - w, cy + gap, cx + r, cy + gap + tipH],
    };
    let best: TipSide = 'right';
    let bestScore = Infinity;
    for (const side of TIP_SIDES) {
      const [l, t, r, b] = boxes[side];
      const outside = Math.max(0, -l) + Math.max(0, r - width) + Math.max(0, -t) + Math.max(0, b - height);
      let covered = 0;
      spots.forEach((o, j) => {
        if (j === i) return;
        const ox = (o.x / 100) * width;
        const oy = (o.y / 100) * height;
        const near = Math.max(l - ox, 0, ox - r) ** 2 + Math.max(t - oy, 0, oy - b) ** 2;
        if (near < (spot / 2 + 2) ** 2) covered++;
      });
      const score = (outside > 0 ? 1000 + outside : 0) + covered * 10;
      if (score < bestScore) [best, bestScore] = [side, score];
    }
    return best;
  });
}

/** "Who fixes this?" on a picture of a real building, with numbered spots for the parts. */
function modelExplorer(pack: Pack, view: BuildingView, type: HomeType, part: Part | undefined, tabs: string): string {
  const parts = pack.maintenance?.parts || [];
  const byId = new Map(parts.map((p) => [p.id, p]));
  const pinned = Object.entries(view.pins).filter(([id]) => byId.has(id));
  const art = pack.art?.[view.file];
  const spots = pinned.map(([id, [x, y]]) => ({ x, y, label: byId.get(id)!.label }));
  const aspect = art ? art.height / art.width : 0.62;
  // Two layouts: the picture beside the answer (wide screens) and full width with smaller spots (tablets).
  // Phones show no label on the picture: the answer right under it starts with the part's name.
  const wide = tipSides(spots, aspect, 600, 44, 15);
  const narrow = tipSides(spots, aspect, 520, 34, 14);
  const pins = pinned
    .map(([id, [x, y]], i) => {
      const cur = part?.id === id ? ' aria-current="true"' : '';
      return `<a class="pin w-${wide[i]} n-${narrow[i]}" style="left:${x}%;top:${y}%" href="${viewHref(view, id)}" tabindex="-1"${cur}><span class="n">${i + 1}</span><span class="tip">${e(byId.get(id)!.label)}</span></a>`;
    })
    .join('');
  const list = pinned
    .map(([id], i) => `<li><a class="chip" href="${viewHref(view, id)}"${part?.id === id ? ' aria-current="true"' : ''}><span class="n" aria-hidden="true">${i + 1}</span>${e(byId.get(id)!.label)}</a></li>`)
    .join('');
  // Parts this picture doesn't show: link to another picture of the same home type that does.
  const views = pack.maintenance?.views || [];
  const others = parts
    .filter((p) => !(p.id in view.pins))
    .map((p) => {
      const elsewhere = views.find((v) => v.id !== view.id && v.homeType === view.homeType && p.id in v.pins);
      const href = viewHref(elsewhere || view, p.id);
      return `<li><a class="chip" href="${href}"${part?.id === p.id ? ' aria-current="true"' : ''}>${e(p.label)}${elsewhere ? ` (${e(elsewhere.label)})` : ''}</a></li>`;
    })
    .join('');
  const rule = part ? part.byHomeType[type.id] : undefined;
  const note = `<p class="applies">The picture shows one building. The answer is the same for every ${e(type.label.toLowerCase())}.</p>`;
  const detail = part && rule
    ? ruleDetail(pack, part, rule, type.label, note)
    : `<section class="panel detail" id="answer"><p>No rule is recorded for this part and home type yet. Ask the manager.</p></section>`;
  const img = picture(pack, view.file, view.alt);
  return `<main id="content"><div class="wrap">
${tabs}
<div class="explore model">
<div class="figwrap"><figure class="model"><div class="stage-wrap"><div class="stage">${img}<div class="pins" aria-hidden="true">${pins}</div></div></div>${view.caption ? `<figcaption>${e(view.caption)}</figcaption>` : ''}</figure></div>
${detail}
<section class="lists" aria-labelledby="h-parts"><h2 class="label" id="h-parts">Parts in this picture</h2><ol class="parts">${list}</ol>
${others ? `<h2 class="label">Not in this picture</h2><ul class="chips other">${others}</ul>` : ''}</section>
</div>
${divider(pack)}<p class="label" style="text-transform:none;letter-spacing:0">${e(pack.community.disclaimer)}</p>
</div></main>`;
}

/** "Who fixes this?", or null when the pack says nothing about it. */
export function explorer(pack: Pack, url: URL): string | null {
  if (!hasFixes(pack)) return null;
  const types = pack.community.homeTypes;
  const parts = pack.maintenance?.parts || [];
  const views = (pack.maintenance?.views || []).filter((v) => pack.art?.[v.file] && types.some((t) => t.id === v.homeType));
  const partParam = url.searchParams.get('part');
  // Pick the building picture: by ?view=, else the first one for ?type= (preferring one that shows ?part=).
  let view = views.find((v) => v.id === url.searchParams.get('view'));
  let type = view ? types.find((t) => t.id === view!.homeType)! : types.find((t) => t.id === url.searchParams.get('type')) || types.find((t) => t.id === views[0]?.homeType) || types[0];
  if (!view) {
    const forType = views.filter((v) => v.homeType === type.id);
    view = forType.find((v) => partParam !== null && partParam in v.pins) || forType[0];
  }
  const firstPin = view ? Object.keys(view.pins).find((id) => parts.some((p) => p.id === id)) : undefined;
  const part = parts.find((p) => p.id === partParam) || parts.find((p) => p.id === firstPin) || parts[0];
  // Tabs: every building picture, then any home type that has no picture (shown on the drawing).
  const tabLinks = [
    ...views.map((v) => {
      const p = part && part.id in v.pins ? part.id : Object.keys(v.pins)[0];
      return `<li><a href="/explorer?view=${e(v.id)}&amp;part=${e(p)}"${view && v.id === view.id ? ' aria-current="true"' : ''}>${e(v.label)}</a></li>`;
    }),
    ...types
      .filter((t) => !views.some((v) => v.homeType === t.id))
      .map((t) => `<li><a href="/explorer?type=${e(t.id)}${part ? `&amp;part=${e(part.id)}` : ''}"${!view && t.id === type.id ? ' aria-current="true"' : ''}>${e(t.label)}</a></li>`),
  ].join('');
  const tabs = `<nav class="viewtabs" aria-label="${views.length ? 'Building view' : 'Home type'}"><ul class="seg">${tabLinks}</ul></nav>`;
  const source = pack.maintenance ? ` From ${e(pack.maintenance.source)}.` : '';
  const head = {
    title: 'Who fixes this?',
    intro: `${view ? 'Tap a numbered spot on the building' : 'Tap a part of the house'} to see who looks after it and whether a change needs approval.${source}`,
  };
  if (view) return layout(pack, 'Who fixes this?', '/explorer', modelExplorer(pack, view, type, part, tabs), head);

  const partChips = parts
    .map((p) => `<li><a class="chip" href="/explorer?type=${e(type.id)}&amp;part=${e(p.id)}"${part && p.id === part.id ? ' aria-current="true"' : ''}>${e(p.label)}</a></li>`)
    .join('');
  const rule = part ? part.byHomeType[type.id] : undefined;
  const detail = part && rule
    ? ruleDetail(pack, part, rule, type.label)
    : `<section class="panel detail"><p>No rule is recorded for this part and home type yet. Ask the manager.</p></section>`;
  const body = `<main id="content"><div class="wrap">
${tabs}
<div class="explore${url.searchParams.has('part') ? ' picked' : ''}"><section class="panel" aria-labelledby="h-parts">
${parts.length ? houseDrawing(pack, type.id, part) : ''}
<h2 class="label" id="h-parts" style="margin-top:16px">${parts.length ? '<span aria-hidden="true">Or pick from the list</span><span class="sr">Parts of the house</span>' : 'Parts of the house'}</h2><ul class="chips">${partChips}</ul>
</section>${detail}</div>
${divider(pack)}<p class="label" style="text-transform:none;letter-spacing:0">${e(pack.community.disclaimer)}</p>
</div></main>`;
  return layout(pack, 'Who fixes this?', '/explorer', body, head);
}

/**
 * A read-only field with a Copy button beside it. `id` is the field's own, and `what` finishes the button's name
 * for screen readers: "the calendar's address". The site's own script (copy/) shows the button and makes it work.
 */
export function copyable(field: string, id: string, what: string): string {
  return `<div class="copyable">${field}<button class="btn outline" type="button" data-copy="${id}" style="display:none">Copy<span class="sr"> ${e(what)}</span></button><span class="sr" role="status"></span></div>`;
}

/** A small color chip beside a color's name. Decorative: the name and code carry the meaning. */
export function swatch(hex: string | undefined): string {
  return hex && /^#[0-9A-Fa-f]{6}$/.test(hex) ? `<span class="swatch" style="background:${hex}" aria-hidden="true"></span>` : '';
}

export function paint(pack: Pack): string | null {
  if (!pack.paint) return null;
  const partNames = Array.from(new Set(pack.paint.groups.flatMap((g) => Object.keys(g.parts))));
  const hasNotes = pack.paint.groups.some((g) => g.note);
  const colors = new Map(pack.paint.colors.map((c) => [c.name, c]));
  const hasChips = pack.paint.colors.some((c) => c.hex);
  // A cell names a color; show its chip and code so nobody has to cross-reference the key.
  const cell = (value: string) => {
    const color = colors.get(value);
    return `<td>${swatch(color?.hex)}${e(value)}${color ? `<br><small>${e(color.code)}</small>` : ''}</td>`;
  };
  const head = `<tr><th scope="col">Group</th>${partNames.map((p) => `<th scope="col">${e(p)}</th>`).join('')}${hasNotes ? '<th scope="col">Notes</th>' : ''}</tr>`;
  const rows = pack.paint.groups
    .map((g) => `<tr><th scope="row">${e(g.label || g.id)}${g.addresses?.length ? `<br><small>${e(g.addresses.join(', '))}</small>` : ''}</th>${partNames.map((p) => cell(g.parts[p] || '')).join('')}${hasNotes ? `<td>${e(g.note || '')}</td>` : ''}</tr>`)
    .join('');
  const key = pack.paint.colors.map((c) => `<li>${swatch(c.hex)}<span><strong>${e(c.name)}</strong><br>${e(c.code)}</span></li>`).join('');
  const chipNote = hasChips
    ? `<p style="max-width:780px"><small>The chips are approximate screen colors, not paint matches.${pack.paint.chipNote ? ` ${e(pack.paint.chipNote)}` : ''} Always choose from the code and a real paint chip.</small></p>`
    : '';
  const typeNotes = Object.entries(pack.paint.typeNotes || {})
    .map(([type, note]) => `<p class="callout" style="max-width:780px"><strong>${e(pack.community.homeTypes.find((t) => t.id === type)?.label || type)}:</strong> ${e(note)}</p>`)
    .join('');
  const body = `<main id="content"><div class="wrap">
<div class="table-wrap"><table><thead>${head}</thead><tbody>${rows}</tbody></table></div>
${typeNotes}
<h2>Color key</h2><ul class="paint-key">${key}</ul>
${chipNote}
</div></main>`;
  return layout(pack, 'Paint colors', '/paint', body, { title: 'Paint colors', intro: `From ${e(pack.paint.source)}. Give the painter or store the code; screen colors are not exact.` });
}

export function customPage(pack: Pack, slug: string): string | null {
  const ref = (pack.community.pages || []).find((p) => p.slug === slug);
  const md = ref ? pack.pages[slug] : undefined;
  if (!ref || md === undefined) return null;
  // The page's own title goes in the heading band, so a first line repeating it is left out.
  const first = /^\s*#\s+(.*)(?:\r?\n|$)/.exec(md);
  const said = first && inline(first[1].trim()).replace(/<[^>]+>/g, '') === e(ref.title);
  const text = said ? md.slice(first[0].length) : md;
  // Lines that are a block of their own (the timeline, a picture) split the Markdown around them.
  let html = '';
  let from = 0;
  for (const m of text.matchAll(PAGE_BLOCK)) {
    html += renderMarkdown(text.slice(from, m.index)).html + (m[1] ? timelineBlock(pack) : pageFigure(pack, m[3], m[2], m[4]));
    from = m.index + m[0].length;
  }
  html += renderMarkdown(text.slice(from)).html;
  return layout(pack, ref.title, `/p/${slug}`, `<main id="content"><div class="wrap"><article class="prose page">${html}</article></div></main>`, { title: ref.title, ...(ref.intro ? { intro: e(ref.intro) } : {}), ...(said ? { id: slugify(first[1].trim()) } : {}) });
}

/** What someone sees at an address the site doesn't have: a search box and the pages people want most. */
export function notFound(pack: Pack): string {
  const c = pack.community;
  const pages: Array<[on: unknown, href: string, name: string, text: string, picture: IconName]> = [
    [true, '/request', 'Send a request', 'A repair, a change or a question.', 'send'],
    [hasFixes(pack), '/explorer', 'Who fixes this?', 'Who looks after each part of a home.', 'house'],
    [true, '/faq', 'Questions and answers', 'Rules, meetings and dues in plain language.', 'question'],
    [pack.library, '/library', 'Documents', 'The governing documents, page by page.', 'book'],
    [c.calendar, '/calendar', 'Calendar', 'Board meetings and other dates.', 'calendar'],
  ];
  const tiles = pages
    .filter(([on]) => on)
    .map(([, href, name, text, i]) => `<li><a class="tile" href="${href}">${icon(i)}<strong>${e(name)}</strong><span>${e(text)}</span></a></li>`)
    .join('');
  const avatar = c.assistant?.avatar ? picture(pack, c.assistant.avatar, '', 'class="avatar"') : '';
  const body = `<main id="content"><div class="wrap">
<div class="lost">${avatar}<div><h2 id="h-lost">Search for it instead</h2>
<form class="ask" action="/faq" method="get" role="search" aria-labelledby="h-lost"><label class="sr" for="q">Search the questions</label><input id="q" name="q" type="search" placeholder="Search rules, repairs, meetings or dues"><button class="btn" type="submit">Search</button></form></div></div>
<h2>Or start here</h2>
<ul class="tiles small">${tiles}</ul>
<p><a class="btn outline" href="/">Go to the home page</a></p>
</div></main>`;
  const head = { title: "We can't find that page", intro: 'The address may have a typo, or the page may have moved.' };
  const style = '.lost{display:flex;align-items:center;gap:28px;margin-bottom:44px}.lost>div{flex:1;min-width:0}.lost h2{margin:0}.lost .ask{margin-top:12px}.lost .ask input{border-color:var(--muted);min-width:0}.lost .avatar{width:132px;height:132px;flex:none}main .tiles.small{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}main .tiles+p{margin:28px 0 0}@media (max-width:620px){.lost{display:block}.lost .avatar{float:left;width:64px;height:64px;margin-right:16px}.lost h2{display:flex;align-items:center;min-height:64px;font-size:24px}.lost .ask{clear:both}.lost .ask input,.lost .btn{flex-basis:100%}}';
  return layout(pack, 'Page not found', '', body, head, style);
}
