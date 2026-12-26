// The addresses for the board's vendor contracts. board-routes.ts has read the form and checked
// who's asking before this runs.

import type { Database } from './db.ts';
import type { Pack } from './types.ts';
import type { BoardHttp } from './board-routes.ts';
import type { BoardContext } from './pages-board.ts';
import { changesFor, STALE_EDIT } from './board.ts';
import { boardFiles, chooseAgain, filesByRecord, saveWithFiles } from './board-files.ts';
import { dueDate } from './clocks.ts';
import { addContract, archiveContract, contractsCsv, contractGroups, contractViews, getContract, listContracts, priceHistory, readContract, updateContract, valuesOf } from './contracts.ts';
import { archivedContractsPage, contractHref, contractPage, CONTRACTS, contractsPage, emptyValues, newContractPage, PRICES, pricesPage, type ContractNames } from './pages-contracts.ts';

export async function contractRoutes(form: FormData | null, url: URL, path: string, db: Database, pack: Pack, ctx: BoardContext, http: BoardHttp, now: Date): Promise<Response | null> {
  if (path === CONTRACTS || path === `${CONTRACTS}.csv`) {
    if (form) return http.refused(405, 'Nothing to send here.');
    const archived = path === CONTRACTS && url.searchParams.get('show') === 'archived';
    const views = contractViews(await listContracts(db, archived), ctx.today);
    if (path !== CONTRACTS) return http.download(contractsCsv(contractGroups(views, ctx.today).flatMap((g) => g.views), await filesByRecord(db, 'contract', views.map((v) => String(v.contract.id)))), `contracts-${ctx.today}.csv`, 'text/csv; charset=utf-8');
    return http.page(archived ? archivedContractsPage(pack, ctx, views) : contractsPage(pack, ctx, views));
  }
  if (path === PRICES) {
    if (form) return http.refused(405, 'Nothing to send here.');
    return http.page(pricesPage(pack, ctx, priceHistory(contractViews(await listContracts(db), ctx.today))));
  }
  if (!path.startsWith(`${CONTRACTS}/`)) return null;
  const live = await listContracts(db);
  const used = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
  const names: ContractNames = { services: used(live.map((c) => c.service)), vendors: used(live.map((c) => c.vendor)) };

  if (path === `${CONTRACTS}/new`) {
    if (form) {
      const { values, row, problems } = readContract((key) => form.get(key));
      if (!row) return http.page(newContractPage(pack, ctx, values, names, [...problems, ...chooseAgain(http, form)]), 422);
      const saved = await saveWithFiles(db, http, form, 'contract', null, ctx.staff, now, async (files) => ({ id: String(await addContract(db, row, ctx.staff, now, files)) }));
      return saved.id ? http.redirect(`${contractHref(Number(saved.id))}?saved=1`) : http.page(newContractPage(pack, ctx, values, names, saved.problems), saved.status);
    }
    const before = live.find((c) => String(c.id) === url.searchParams.get('after'));
    if (!before) return http.page(newContractPage(pack, ctx, emptyValues(), names));
    // The next one starts where the last ends, with the same terms to check. Its price and paperwork are its own.
    const values = { ...valuesOf(before), starts_on: before.ends_on ? dueDate(before.ends_on, 1, 'calendar') : '', ends_on: '', cost: '', cost_per: '', price_year: before.price_year && !before.ends_on ? String(before.price_year + 1) : '', cost_note: '', paper: 'none', links: '', note: '' };
    return http.page(newContractPage(pack, ctx, values, names, [], `This starts with what the ${before.service} contract with ${before.vendor} says. Check each part against the new one.`));
  }

  const id = /^[1-9]\d{0,9}$/.exec(path.slice(CONTRACTS.length + 1));
  const contract = id && (await getContract(db, Number(id[0])));
  if (!contract) return http.notFound();
  const show = async (options: Parameters<typeof contractPage>[6], status = 200) => {
    const whole = url.searchParams.get('history') === 'all';
    const fresh = (await getContract(db, contract.id))!;
    const around = [...(await listContracts(db)).filter((c) => c.id !== fresh.id), fresh];
    const views = contractViews(around, ctx.today);
    const view = views.find((v) => v.contract.id === fresh.id)!;
    const prices = priceHistory(views).find((h) => h.points.some((p) => p.view === view));
    return http.page(contractPage(pack, ctx, view, await changesFor(db, 'contract', String(fresh.id), whole ? 0 : undefined), names, prices, { ...options, wholeHistory: whole, files: await boardFiles(db, 'contract', [String(fresh.id)]) }), status);
  };
  if (!form) return show({ saved: url.searchParams.has('saved') });
  const step = String(form.get('form-action') || '');
  if (step === 'archive' || step === 'restore') {
    await archiveContract(db, contract.id, step === 'archive', ctx.staff, now);
    return http.redirect(contractHref(contract.id));
  }
  const { values, row, problems } = readContract((key) => form.get(key));
  // Said before what's wrong with the form: the page that comes back carries the latest revision, so
  // the next save would go over the other person's changes without a word.
  if (String(form.get('form-seen')) !== String(contract.revision)) return show({ problems: [STALE_EDIT, ...problems, ...chooseAgain(http, form)], values }, 409);
  if (!row) return show({ problems: [...problems, ...chooseAgain(http, form)], values }, 422);
  const own = String(contract.id);
  const saved = await saveWithFiles(db, http, form, 'contract', own, ctx.staff, now, async (files) => ((await updateContract(db, contract, row, ctx.staff, now, files)) ? { id: own } : { problems: [STALE_EDIT] }));
  return saved.id ? http.redirect(`${contractHref(contract.id)}?saved=1`) : show({ problems: saved.problems, values }, saved.status);
}
