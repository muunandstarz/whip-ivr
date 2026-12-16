// @vitest-environment happy-dom
import React, { act, useState, useEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { initialInsuranceDirectDraft, directDemandItems, directMoney, directRepairDays, calculateDirectLou, validateInsuranceDirectDemand, inferInsuranceDirectMarket, isFullWhipClaimNumber } from '@shared/insuranceDirect';
import { buildDvReportReference, dvReportConflicts } from '@shared/insuranceDirectDv';
import { MARKET_PRICING, findLouVehicleRate, louRateSourceLabel } from '@shared/louRates';
import { useDocgenPdfUrl } from '@/hooks/useDocgenPdfUrl';
import { createInsuranceDirectPdf as renderInsuranceDirectPdf } from '@/lib/insuranceDirectPdf';
import { restoreScalarRecord } from '@/lib/docgenDraftState';

const source = readFileSync('client/src/pages/DocGenerator.tsx', 'utf8');
const isolated = source.slice(source.indexOf('export function LOUCalculatorTab('), source.indexOf('// ─── Tab: Medical Bill Review')).replace('export function', 'function');
const compiled = ts.transpileModule(isolated, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const utilizationHelpers = ts.transpileModule(source.slice(source.indexOf('type LouUtilizationRow ='), source.indexOf('type LouSupportingSchedule =')), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const actualUtilization = new Function(utilizationHelpers + '\nreturn { summarizeLouUtilizationRows, louUtilizationSourceNote, louUtilizationReconciliation, formatLouUtilization };')();
const summarizeRows = vi.fn((rows: any[]) => actualUtilization.summarizeLouUtilizationRows(rows));
const sourceNote = vi.fn((rows: any[]) => actualUtilization.louUtilizationSourceNote(rows));
let utilizationData: any[] | undefined;
const utilizationQuery = vi.fn((_input: any, _options: any) => ({ data: utilizationData }));
let root: Root, container: HTMLDivElement, dvProps: any, repairProps: any;
let impersonating: any = null;
const user = { id: 1, name: 'Synthetic Admin', email: 'admin@example.test', handlerProfileId: 1 };
const directory = [ { id: 1, name: 'Synthetic Admin', email: 'admin@example.test', extension: '001' }, { id: 2, name: 'Synthetic Handler', email: 'handler@example.test', extension: '012' } ];
const pdf = vi.fn((_input: any) => ({ output: () => 'synthetic' }));
const appendPacket = vi.fn(async (_cover: Uint8Array, _file: File): Promise<Uint8Array> => new Uint8Array([37,80,68,70]));
const blank = () => null;
const Field = ({ id, value, onChange, type = 'text', label }: any) => React.createElement('label', null, label, React.createElement('input', { id, type, value, onChange: (event: any) => onChange(event.target.value) }));
const Input = (props: any) => React.createElement('input', props);
const Button = ({ children, asChild, variant, size, ...props }: any) => asChild ? children : React.createElement('button', props, children);
const Panel = ({ children, title }: any) => React.createElement('div', null, React.createElement('h3', null, title), children);
const scope = {
  React, useState, useEffect, useRef, useDocgenPdfUrl, restoreScalarRecord, Suspense: React.Suspense, DocGeneratorLoading: blank,
  useAuth: () => ({ user, loading: false }), useImpersonation: () => ({ impersonating }),
  trpc: { handlers: { list: { useQuery: () => ({ data: directory }) } }, lou: { getMarketPricing: { useQuery: () => ({ data: MARKET_PRICING }) }, getUtilRows: { useQuery: utilizationQuery } }, docgen: { readInsuranceDirectRepair: { useMutation: () => ({ mutateAsync: vi.fn() }) } } },
  getHandlerExtension: () => null, initialInsuranceDirectDraft, directDemandItems, directMoney, directRepairDays, calculateDirectLou, validateInsuranceDirectDemand, inferInsuranceDirectMarket, isFullWhipClaimNumber, buildDvReportReference, dvReportConflicts, findLouVehicleRate, louRateSourceLabel,
  summarizeLouUtilizationRows: summarizeRows, louUtilizationSourceNote: sourceNote, louUtilizationReconciliation: actualUtilization.louUtilizationReconciliation, formatLouUtilization: actualUtilization.formatLouUtilization,
  formatNorthAmericanLetterDate: (value: any) => value, WHIP_LOGO_B64: '', createStandaloneLouPdf: pdf, createInsuranceDirectPdf: pdf, appendInsuranceDirectDvReport: appendPacket, getPDFDataUrl: () => 'data:application/pdf,synthetic', downloadPDF: vi.fn(), toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  Field, Input, Button, Panel, Label: ({ children, ...props }: any) => React.createElement('label', props, children), TextareaField: Field,
  HandlerSelect: Field, PreviewPanel: blank,
  InsuranceDirectDvReview: (props: any) => { dvProps = { ...props, onApply: (report: any) => { props.onSourceFile(new File(['synthetic'], 'completed-dv.pdf', {type:'application/pdf'})); props.onApply(report); } }; return React.createElement('div', { id: 'synthetic-dv-reader' }); },
  InsuranceDirectRepairUpload: (props: any) => { repairProps = props; return React.createElement('div', { id: 'synthetic-repair-reader' }); },
  Calculator: blank, ExternalLink: blank, Search: blank, RefreshCw: blank, Download: blank, Eye: blank,
};
const Calculator = new Function(...Object.keys(scope), compiled + '\nreturn LOUCalculatorTab;')(...Object.values(scope));
const ownClaim = 'RCK-2026-111111-222222';
const vin = '5YJ3E1EA0PF000001';
const report = { reportId: 'SYNTHETIC-1', reportDate: '2026-11-15', appraiser: 'Synthetic Appraisal', methodology: 'Market opinion', claimNumber: ownClaim, claimNumberRole: 'our', claimantName: 'Synthetic Owner', vehicleYear: '2025', vehicleMake: 'Toyota', vehicleModel: 'Camry LE', vin, dateOfLoss: '2026-11-01', repairFacility: 'Synthetic Total Recon', dvAmount: '2345.67', prelossValue: '', postlossValue: '', adjustedVehicleValue: '', dvSourcePage: '4', warnings: [], carfaxReported: true, carrierClaimNumber: 'CARRIER-1', carrierName: 'Synthetic Carrier', carrierAdjusterName: 'Synthetic Adjuster', carrierInsuredName: 'Synthetic Insured', driverName: 'Synthetic Driver', repairStart: '2026-11-03', returnedToService: '2026-11-13', repairCompleted: '2026-11-12', roNumber: 'SYNTHETIC-RO' };
const mount = async (draft?: any) => { await act(async () => root.render(React.createElement(Calculator, { initialDraft: draft }))); };
const field = (id: string) => container.querySelector(`#${id}`) as HTMLInputElement;
const change = async (id: string, value: string) => {
  const input = field(id);
  await act(async () => {
    const prototype = input.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
};
const click = async (id: string) => { await act(async () => field(id).click()); };
const draft = (extra: any = {}) => ({ claimNumber: ownClaim, adverseClaimNo: 'CARRIER-1', adverseCarrier: 'Synthetic Carrier', dateOfLoss: '2026-11-01', ymm: '2025 Toyota Camry LE', vin, memberDriver: 'Synthetic Driver', repairFacility: 'Synthetic Total Recon', dropOffDate: '2026-11-03', pickUpDate: '2026-11-13', directDraft: { ...initialInsuranceDirectDraft(), mode: 'both', letterDate: '2026-12-01', repairCompleted: '2026-11-12' }, workflowProgress: { stage: 3 }, ...extra });

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; sessionStorage.clear(); impersonating = null; utilizationData = undefined; utilizationQuery.mockClear(); summarizeRows.mockClear(); sourceNote.mockClear(); scope.downloadPDF.mockClear(); pdf.mockClear(); appendPacket.mockClear(); dvProps = null; repairProps = null; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); Element.prototype.scrollIntoView = vi.fn(); URL.createObjectURL = vi.fn(() => 'blob:synthetic-packet'); URL.revokeObjectURL = vi.fn(); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); });

describe('Simplified Insurance Direct executable workspace', () => {
  it('opens LOU directly with exactly two steps, no gates, default liability and no default market', async () => {
    await mount();
    expect(field('lou-direct-mode').value).toBe('lou');
    expect(container.querySelectorAll('nav[aria-label="Insurance Direct workflow steps"] button')).toHaveLength(2);
    expect(field('lou-market').value).toBe('');
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
    expect(container.textContent).toContain('The handling carrier has accepted liability for this loss.');
    expect(container.querySelector('#lou-preview-form')).not.toBeNull();
    expect(container.querySelector('#synthetic-dv-reader')).toBeNull();
  });
  it('lets Both skip straight to step 2 and automatically fills report facts and exact 2025 model-year rate', async () => {
    await mount(); await change('lou-direct-mode', 'both');
    expect(field('lou-open-dv-calculator').getAttribute('href')).toBe('https://dvcalc-unkzbfqd.manus.space/agent-login');
    expect(field('lou-step-letter').disabled).toBe(false);
    await click('lou-step-letter');
    await act(async () => dvProps.onApply(report));
    expect(field('lou-claim').value).toBe(ownClaim);
    expect(field('lou-carrier').value).toBe('Synthetic Carrier');
    expect(field('lou-adjuster').value).toBe('Synthetic Adjuster');
    expect(field('lou-driver').value).toBe('Synthetic Driver');
    expect(field('lou-facility').value).toBe('Synthetic Total Recon');
    expect(field('lou-insured').value).toBe('Synthetic Insured');
    expect(field('lou-market').value).toBe('DC');
    expect(field('lou-vehicle-type').value).toBe('Toyota Camry (2025 & newer)');
    expect(dvProps.confirmed).toBe(true);
    expect(field('lou-final-download').disabled).toBe(false);
    expect(container.textContent).toContain('LOU: 10 days × $61.29/day = $612.90');
    expect(repairProps.current.adjuster).toBe('Synthetic Adjuster');
    expect(repairProps.current.insuredName).toBe('Synthetic Insured');
    expect(field('lou-pickup').value).toBe('2026-11-13');
    await change('lou-vin', '5YJ3E1EA0PF000002');
    expect(dvProps.confirmed).toBe(false);
    expect(field('lou-final-download').disabled).toBe(true);
  });
  it('preserves manual facts across uploads and market overrides until prefix changes', async () => {
    await mount(draft({ adverseCarrier: 'Manual Carrier', adjuster: 'Manual Adjuster', repairFacility: 'Manual Shop', marketCode: 'MIA', marketExplicit: true, workflowProgress: { version: 2, stage: 2 } }));
    await act(async () => dvProps.onApply(report));
    expect(field('lou-carrier').value).toBe('Manual Carrier');
    expect(field('lou-adjuster').value).toBe('Manual Adjuster');
    expect(field('lou-facility').value).toBe('Manual Shop');
    expect(field('lou-market').value).toBe('MIA');
    await act(async () => repairProps.onApply({ carrier: 'Other Carrier', adjuster: 'Other Adjuster', repairFacility: 'Other Shop' }));
    expect(field('lou-carrier').value).toBe('Manual Carrier');
    expect(field('lou-facility').value).toBe('Manual Shop');
    await change('lou-claim', 'RCK-2026-111111-333333');
    expect(field('lou-market').value).toBe('MIA');
    await change('lou-claim', 'ATL-2026-111111-333333');
    expect(field('lou-market').value).toBe('ATL');
  });
  it('never restores source approval and does not default an unknown legacy claim to DC', async () => {
    await mount(draft({ claimNumber: 'ZZZ-2026-111111-222222', marketCode: 'DC', dvSourceConfirmation: 'stale', directDraft: { ...initialInsuranceDirectDraft(), mode: 'both', dvAmount: '2345.67', dvMethod: 'Old report', evidenceConfirmed: true, dopConfirmed: true, letterDate: '2026-12-01' } }));
    expect(field('lou-market').value).toBe('');
    expect(dvProps.confirmed).toBe(false);
    expect(field('lou-final-download').disabled).toBe(true);
    expect(JSON.parse(sessionStorage.getItem('lou_calc_state')!).workflowProgress).toEqual({ version: 2, stage: 2 });
  });
  it('uses the impersonated handler instead of restored admin contact and preserves manual extension edits', async () => {
    impersonating = { id: 2, name: 'Synthetic Handler', email: 'handler@example.test' };
    await mount(draft({ louHandlerName: 'Synthetic Admin', directDraft: { ...initialInsuranceDirectDraft(), mode: 'lou', handlerEmail: 'admin@example.test', handlerExtension: '001' } }));
    expect(field('lou-handler').value).toBe('Synthetic Handler');
    expect(field('lou-handler-ext').value).toBe('012');
    expect(field('lou-handler-email').value).toBe('handler@example.test');
    await change('lou-handler-ext', '999');
    await mount();
    expect(field('lou-handler-ext').value).toBe('999');
  });
  it('DV-only requires completion but not LOU dates/market, and optional carrier contacts do not block', async () => {
    await mount(draft({ directDraft: { ...initialInsuranceDirectDraft(), mode: 'dv', letterDate: '2026-12-01' }, dropOffDate: '', pickUpDate: '' }));
    await act(async () => dvProps.onApply({ ...report, repairStart: '', returnedToService: '', repairCompleted: '', carrierAdjusterName: '', carrierInsuredName: '' }));
    expect(container.querySelector('#lou-dropoff')).toBeNull();
    expect(field('lou-completed')).not.toBeNull();
    expect(field('lou-final-download').disabled).toBe(true);
    await change('lou-completed', '2026-11-12');
    expect(field('lou-final-download').disabled).toBe(false);
    expect(field('lou-adjuster').value).toBe('');
    expect(field('lou-insured').value).toBe('');
  });
  it('refreshes an automatic model-year match and never chooses an unavailable or ambiguous neighboring type', async () => {
    await mount(draft({ directDraft: { ...initialInsuranceDirectDraft(), mode: 'lou' } }));
    expect(field('lou-vehicle-type').value).toBe('Toyota Camry (2025 & newer)');
    await change('lou-ymm', '2024 Toyota Camry LE');
    expect(field('lou-vehicle-type').value).toBe('Toyota Camry (2024 & older)');
    await change('lou-ymm', 'Toyota Camry LE');
    expect(field('lou-vehicle-type').value).toBe('');
    await change('lou-ymm', '2025 Toyota Highlander Hybrid');
    expect(field('lou-vehicle-type').value).toBe('Toyota Highlander Hybrid');
    await change('lou-market', 'MIA');
    expect(field('lou-vehicle-type').value).toBe('');
  });
});

describe('Fresh report and blank-identity approval regression', () => {
  it('replaces prior automatic DV fields after upload invalidation, but preserves deliberate manual DV edits', async () => {
    await mount(draft());
    await act(async () => dvProps.onApply(report));
    expect(field('lou-dv-amount').value).toBe('2345.67');
    await act(async () => dvProps.onInvalidate());
    await act(async () => dvProps.onApply({ ...report, dvAmount: '2500.00', reportId: 'SYNTHETIC-CORRECTED' }));
    expect(field('lou-dv-amount').value).toBe('2500.00');
    expect(field('lou-dv-method').value).toContain('SYNTHETIC-CORRECTED');
    expect(dvProps.confirmed).toBe(true);
    await change('lou-dv-amount', '999');
    await act(async () => dvProps.onInvalidate());
    await act(async () => dvProps.onApply({ ...report, dvAmount: '2600.00', reportId: 'SYNTHETIC-SECOND' }));
    expect(field('lou-dv-amount').value).toBe('999');
    expect(dvProps.confirmed).toBe(false);
    expect(field('lou-final-download').disabled).toBe(true);
  });
  it('retains matched source approval when a repair upload supplies the previously missing Whip reference', async () => {
    await mount({ directDraft: { ...initialInsuranceDirectDraft(), mode: 'both' }, workflowProgress: { stage: 2 } });
    await act(async () => dvProps.onApply({ ...report, claimNumber: '', claimNumberRole: 'unknown' }));
    expect(field('lou-claim').value).toBe('');
    expect(dvProps.confirmed).toBe(false);
    await act(async () => repairProps.onApply({ claimNumber: ownClaim }));
    expect(field('lou-claim').value).toBe(ownClaim);
    expect(dvProps.confirmed).toBe(true);
  });
  it('offers only the ten approved markets, and switching into handler preview replaces administrator contact', async () => {
    await mount();
    expect([...field('lou-market').querySelectorAll('option')].map(option => option.value)).toEqual(['', 'DC', 'BWI', 'ATL', 'CHI', 'MIA', 'ORL', 'PHL', 'RIC', 'BOS', 'DAL']);
    expect(field('lou-handler').value).toBe('Synthetic Admin');
    impersonating = { id: 2, name: 'Synthetic Handler', email: 'handler@example.test' };
    await mount();
    expect(field('lou-handler').value).toBe('Synthetic Handler');
    expect(field('lou-handler-email').value).toBe('handler@example.test');
    expect(field('lou-handler-ext').value).toBe('012');
  });
});

describe('Manual completed-source callback safeguards', () => {
  it('requires valid matching identity and positive report facts, and invalidates manual approval after edits', async () => {
    await mount(draft({ directDraft: { ...initialInsuranceDirectDraft(), mode: 'both', letterDate: '2026-12-01', dvAmount: '999.00', dvMethod: 'Synthetic completed appraisal ID 7, final DV opinion page 4' } }));
    expect(dvProps.confirmed).toBe(false);
    await act(async () => dvProps.onManualConfirm(true));
    expect(dvProps.confirmed).toBe(true);
    await change('lou-dv-amount', '1000');
    expect(dvProps.confirmed).toBe(false);
    await change('lou-vin', 'INVALID');
    await act(async () => dvProps.onManualConfirm(true));
    expect(dvProps.confirmed).toBe(false);
    expect(field('lou-final-download').disabled).toBe(true);
  });
});

 describe('Source-backed estimate-date fallback', () => {
  it('uses explicit estimate date only when report repair start is absent, not report date', async () => {
    await mount({directDraft:{...initialInsuranceDirectDraft(),mode:'both'},workflowProgress:{stage:2}});
    await act(async()=>dvProps.onApply({...report,repairStart:'',estimateDate:'2026-11-04'}));
    expect(field('lou-dropoff').value).toBe('2026-11-04');
    expect(field('lou-pickup').value).toBe('2026-11-13');
    expect(field('lou-dropoff').value).not.toBe(report.reportDate);
  });
 });

 describe('DV report attachment source availability', () => {
  it('requires the in-memory upload even if report facts have been approved', async () => {
    await mount(draft());
    await act(async () => dvProps.onApply(report));
    expect(field('lou-final-download').disabled).toBe(false);
    expect(container.querySelector('#lou-dv-attachment-status')?.textContent).toContain('completed-dv.pdf');
    await act(async () => dvProps.onSourceFile(null));
    expect(dvProps.confirmed).toBe(true);
    expect(field('lou-final-download').disabled).toBe(true);
  });
  it('drops the source when switching to LOU-only and requires re-upload on return to DV', async () => {
    await mount(draft());
    await act(async () => dvProps.onApply(report));
    await change('lou-direct-mode','lou');
    expect(container.querySelector('#lou-dv-attachment-status')).toBeNull();
    await change('lou-direct-mode','both');
    await click('lou-step-letter');
    expect(field('lou-final-download').disabled).toBe(true);
  });
 });

 describe('Merged packet async preview safeguards', () => {
  it('previews the merged PDF using the exact original source file', async () => {
    await mount(draft());await act(async () => dvProps.onApply(report));
    await click('lou-final-preview');
    expect(appendPacket).toHaveBeenCalledOnce();
    expect(appendPacket.mock.calls[0][1].name).toBe('completed-dv.pdf');
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    expect(field('lou-final-download').disabled).toBe(false);
  });
  it('does not expose or download a late packet after claim fields change', async () => {
    let resolve!: (value: Uint8Array) => void;
    appendPacket.mockImplementationOnce(() => new Promise(done => {resolve=done;}));
    await mount(draft());await act(async () => dvProps.onApply(report));
    await click('lou-final-preview');
    expect(field('lou-final-download').disabled).toBe(true);
    await change('lou-carrier','Changed carrier');
    await act(async () => resolve(new Uint8Array([37,80,68,70])));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
  it('does not create a partial preview when attaching fails', async () => {
    appendPacket.mockRejectedValueOnce(new Error('The report could not be attached.'));
    await mount(draft());await act(async () => dvProps.onApply(report));
    await click('lou-final-preview');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(field('lou-final-download').disabled).toBe(false);
  });
 });


describe('Actual repair completion and optional liability regressions', () => {
  const louDraft = (direct: any = {}, extra: any = {}) => draft({
    ...extra,
    directDraft: { ...initialInsuranceDirectDraft(), mode: 'lou', letterDate: '2026-12-01', repairCompleted: '2026-11-12', ...direct },
  });
  const reload = async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount();
  };

  it('keeps release separate from missing completion and accepts a later repair source', async () => {
    await mount(louDraft({ repairCompleted: '' }));
    await act(async () => repairProps.onApply({ returnedToService: '2026-11-13' }));
    expect(field('lou-pickup').value).toBe('2026-11-13');
    expect(field('lou-completed').value).toBe('');
    expect(repairProps.current.repairCompleted).toBe('');
    expect(field('lou-completed').closest('details')?.open).toBe(true);
    expect(container.textContent).toContain('Enter the repair completed date.');
    expect(field('lou-final-preview').disabled).toBe(true);
    expect(field('lou-final-download').disabled).toBe(true);
    expect(JSON.parse(sessionStorage.getItem('lou_calc_state')!).directDraft.repairCompleted).toBe('');
    await reload();
    expect(field('lou-completed').value).toBe('');
    expect(repairProps.current.repairCompleted).toBe('');
    await act(async () => repairProps.onApply({ repairCompleted: '2026-11-12' }));
    expect(field('lou-completed').value).toBe('2026-11-12');
    expect(field('lou-pickup').value).toBe('2026-11-13');
    expect(field('lou-final-download').disabled).toBe(false);
    await click('lou-final-preview');
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ repairCompleted: '2026-11-12', repairEnd: '2026-11-13', louDays: 10, louAmount: 612.9 }));
  });

  it.each(['both', 'dv'])('allows a later DV source to supply actual completion in %s without release becoming completion', async mode => {
    await mount(louDraft({ mode, repairCompleted: '' }));
    await act(async () => dvProps.onApply({ ...report, repairCompleted: '' }));
    expect(field('lou-completed').value).toBe('');
    expect(repairProps.current.repairCompleted).toBe('');
    expect(field('lou-final-download').disabled).toBe(true);
    if (mode === 'dv') expect(container.querySelector('#lou-dropoff')).toBeNull();
    await act(async () => dvProps.onApply(report));
    expect(field('lou-completed').value).toBe('2026-11-12');
    expect(field('lou-final-download').disabled).toBe(false);
    await click('lou-final-preview');
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ repairCompleted: '2026-11-12', repairEnd: '2026-11-13', hasLou: mode === 'both', hasDv: true }));
  });

  it('requires manual completion when the source omits it and preserves that fact across later prefill', async () => {
    await mount(louDraft({ repairCompleted: '' }));
    expect(field('lou-completed').value).toBe('');
    await change('lou-completed', '2026-11-11');
    await act(async () => repairProps.onApply({ repairCompleted: '2026-11-12' }));
    expect(field('lou-completed').value).toBe('2026-11-11');
    expect(repairProps.current.repairCompleted).toBe('2026-11-11');
    expect(field('lou-final-download').disabled).toBe(false);
    await click('lou-final-download');
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ repairCompleted: '2026-11-11', repairEnd: '2026-11-13' }));
  });

  it.each([
    { name: 'completion before intake', completion: '2026-11-02', release: '2026-11-13', error: 'Repair completion cannot precede the out-of-service start.' },
    { name: 'completion after release', completion: '2026-11-14', release: '2026-11-13', error: 'Repair completion cannot follow the return-to-service date.' },
    { name: 'release after letter', completion: '2026-11-12', release: '2027-01-01', error: 'Return-to-service date cannot follow the letter date; this form is for completed repairs.' },
  ])('blocks preview/download for $name without producing a PDF', async ({ completion, release, error }) => {
    await mount(louDraft({ repairCompleted: completion }, { pickUpDate: release }));
    expect(container.textContent).toContain(error);
    expect(field('lou-final-preview').disabled).toBe(true);
    expect(field('lou-final-download').disabled).toBe(true);
    await click('lou-final-preview');
    await click('lou-final-download');
    expect(pdf).not.toHaveBeenCalled();
    await change('lou-completed', '2026-11-12');
    await change('lou-pickup', '2026-11-13');
    expect(field('lou-final-download').disabled).toBe(false);
  });

  it.each(['initialDraft', 'sessionStorage'])('preserves an explicit blank liability from %s through prefill, reload and both output actions', async source => {
    const saved = louDraft({ liabilityStatement: '' });
    if (source === 'sessionStorage') sessionStorage.setItem('lou_calc_state', JSON.stringify(saved));
    await mount(source === 'initialDraft' ? saved : undefined);
    expect(field('lou-liability').value).toBe('');
    expect(container.textContent).not.toContain('The handling carrier has accepted liability for this loss.');
    await act(async () => repairProps.onApply({ repairCompleted: '2026-11-12', carrier: 'Other Carrier' }));
    expect(field('lou-liability').value).toBe('');
    expect(JSON.parse(sessionStorage.getItem('lou_calc_state')!).directDraft.liabilityStatement).toBe('');
    await reload();
    expect(field('lou-liability').value).toBe('');
    expect(field('lou-final-preview').disabled).toBe(false);
    expect(field('lou-final-download').disabled).toBe(false);
    await click('lou-final-preview');
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ liabilityStatement: '', repairCompleted: '2026-11-12', louAmount: 612.9 }));
    await click('lou-final-download');
    expect(pdf).toHaveBeenCalledTimes(2);
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ liabilityStatement: '' }));
    expect(scope.downloadPDF).toHaveBeenLastCalledWith(expect.anything(), `Whip_Insurance_Direct_LOU_${ownClaim}.pdf`);
  });

  it('persists clearing the new-form default and does not restore it after a DV prefill', async () => {
    await mount(louDraft({ mode: 'both' }));
    expect(field('lou-liability').value).toBe(initialInsuranceDirectDraft().liabilityStatement);
    await change('lou-liability', '');
    await act(async () => dvProps.onApply(report));
    expect(field('lou-liability').value).toBe('');
    expect(field('lou-final-download').disabled).toBe(false);
    await click('lou-final-preview');
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ liabilityStatement: '', hasLou: true, hasDv: true }));
    await reload();
    expect(field('lou-liability').value).toBe('');
    // Refresh still requires the original source file; blank liability grants no source approval.
    expect(field('lou-final-download').disabled).toBe(true);
    await act(async () => dvProps.onApply(report));
    expect(field('lou-liability').value).toBe('');
    expect(field('lou-final-download').disabled).toBe(false);
  });

  it('keeps the approved default for a legacy draft with no liability field', async () => {
    const saved = louDraft();
    delete (saved.directDraft as any).liabilityStatement;
    await mount(saved);
    expect(field('lou-liability').value).toBe(initialInsuranceDirectDraft().liabilityStatement);
    expect(field('lou-final-download').disabled).toBe(false);
    await click('lou-final-preview');
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ liabilityStatement: initialInsuranceDirectDraft().liabilityStatement }));
  });

  it.each(['lou', 'dv', 'both'])('renders the actual %s PDF with blank liability, real completion, and unchanged amounts', async mode => {
    await mount(louDraft({ mode, liabilityStatement: '' }));
    if (mode !== 'lou') await act(async () => dvProps.onApply(report));
    expect(field('lou-liability').value).toBe('');
    expect(field('lou-final-preview').disabled).toBe(false);
    await click('lou-final-preview');
    const input = pdf.mock.calls[0][0];
    expect(input).toMatchObject({ liabilityStatement: '', repairCompleted: '2026-11-12', repairEnd: '2026-11-13', louAmount: mode === 'dv' ? 0 : 612.9, dvAmount: mode === 'lou' ? 0 : 2345.67 });
    const doc = renderInsuranceDirectPdf(input);
    expect(doc.output()).toMatch(/^%PDF-/);
    const text = Array.from(doc.output().matchAll(/\(((?:\\[\s\S]|[^\\)])*)\)\s*Tj/g), match => match[1]).join(' ');
    expect(text).toContain('The vehicle, owned by Metrocars Leasing Corp., was repaired at');
    expect(text).toContain('2026-11-12');
    expect(text).not.toContain(initialInsuranceDirectDraft().liabilityStatement);
    expect(text).not.toMatch(/undefined|NaN|\[carrier\]/);
    expect(text).toContain(mode === 'both' ? 'Pay $2,958.57.' : mode === 'dv' ? 'Pay $2,345.67.' : 'Pay $612.90.');
  });

  it.each(['[carrier] accepted on [date].', '{carrier} accepted.', 'Unresolved facts}'])('rejects nonblank unresolved liability %j after draft reload', async liabilityStatement => {
    await mount(louDraft({ liabilityStatement }));
    await reload();
    expect(field('lou-liability').value).toBe(liabilityStatement);
    expect(container.textContent).toContain('Replace every square-bracket or brace placeholder');
    expect(field('lou-final-preview').disabled).toBe(true);
    expect(field('lou-final-download').disabled).toBe(true);
    expect(pdf).not.toHaveBeenCalled();
    await change('lou-liability', '');
    expect(field('lou-final-download').disabled).toBe(false);
  });
});

describe('LOU utilization completed-range performance and query regressions', () => {
  const louDraft = (extra: any = {}, direct: any = {}) => draft({
    dropOffDate: '2026-11-05', pickUpDate: '2026-11-20', ...extra,
    directDraft: { ...initialInsuranceDirectDraft(), mode: 'lou', letterDate: '2026-12-16', repairCompleted: '2026-11-20', ...direct },
  });
  const query = () => utilizationQuery.mock.lastCall!;
  const rows = () => summarizeRows.mock.lastCall![0] as any[];
  const expectNoRows = () => {
    expect(summarizeRows.mock.calls.length).toBeGreaterThan(0);
    expect(summarizeRows.mock.calls.every(([value]) => value.length === 0)).toBe(true);
    expect(sourceNote.mock.calls.every(([value]) => value.length === 0)).toBe(true);
    expect(container.textContent).not.toContain('Monthly Fleet Utilization Snapshot Preview');
  };
  const expectBlocked = () => {
    for (const id of ['lou-final-preview', 'lou-final-download', 'lou-preview-form', 'lou-download-form']) expect(field(id).disabled).toBe(true);
  };
  const clearRowObservations = () => { utilizationQuery.mockClear(); summarizeRows.mockClear(); sourceNote.mockClear(); };
  const reportedRows = () => Array.from({ length: 15 }, (_, index) => ({
    date: `2026-11-${String(index + 5).padStart(2, '0')}`, fleet: 749, rented: 739, available: 10,
    utilization: 98.7, sourceMonth: 'November 2026', dataStatus: 'reported',
  }));

  it('returns promptly for the exact 2099 returned-to-service edit without daily fallback work, then corrects to the same valid calculation', async () => {
    await mount(louDraft());
    expect(query()).toEqual([{ marketCode: 'DC', dropOff: '2026-11-05', pickUp: '2026-11-20' }, { enabled: true, staleTime: 300_000 }]);
    expect(rows()).toHaveLength(15);
    expect(field('lou-calculator-total').textContent).toBe('$919.35');
    clearRowObservations();
    // Fail at the first daily formatting operation if the range guard regresses,
    // rather than spending the reproduced >12 seconds formatting 26,678 days.
    const locale = vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(() => { throw new Error('An invalid range must not format any utilization day.'); });
    const started = performance.now();
    await change('lou-pickup', '2099-11-20');
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(directRepairDays('2026-11-05', '2099-11-20')).toBe(26_678);
    expect(locale).not.toHaveBeenCalled();
    expect(field('lou-pickup').value).toBe('2099-11-20');
    expect(field('lou-pickup').disabled).toBe(false);
    expect(JSON.parse(sessionStorage.getItem('lou_calc_state')!).pickUpDate).toBe('2099-11-20');
    expect(container.textContent).toContain('Return-to-service date cannot follow the letter date; this form is for completed repairs.');
    expect(query()[0]).toEqual({ marketCode: 'DC', dropOff: '2026-11-05', pickUp: '2099-11-20' });
    expect(utilizationQuery.mock.calls.every(([, options]) => options.enabled === false)).toBe(true);
    expectNoRows();
    expectBlocked();
    for (const id of ['lou-final-preview', 'lou-final-download', 'lou-preview-form', 'lou-download-form']) await click(id);
    expect(pdf).not.toHaveBeenCalled();
    expect(scope.downloadPDF).not.toHaveBeenCalled();
    locale.mockRestore();
    await change('lou-pickup', '2026-11-20');
    expect(field('lou-pickup').value).toBe('2026-11-20');
    expect(field('lou-final-download').disabled).toBe(false);
    expect(field('lou-download-form').disabled).toBe(false);
    expect(query()[1].enabled).toBe(true);
    expect(rows()).toHaveLength(15);
    expect(rows().every(row => row.dataStatus === 'unavailable' && row.utilization === '—')).toBe(true);
    expect(rows()[0].date).toBe(new Date('2026-11-05T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }));
    expect(rows()[14].date).toBe(new Date('2026-11-19T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }));
    await click('lou-final-preview');
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ louDays: 15, dailyRate: 61.29, louAmount: 919.35, louRecord: expect.objectContaining({ days: 15, amount: 919.35, snapshots: [expect.objectContaining({ repairDays: 15, dataStatus: 'unavailable', utilization: '—' })] }) }));
  });

  it('ignores retained source rows on an invalid period before reading or formatting them, and restores reported snapshots after correction', async () => {
    utilizationData = reportedRows();
    await mount(louDraft());
    expect(rows()).toHaveLength(15);
    expect(container.querySelector('tbody')?.textContent).toContain('November 2026');
    expect(container.querySelector('tbody')?.textContent).toContain('98.7%');
    const retainedDate = vi.fn(() => { throw new Error('Invalid ranges must not read retained source rows.'); });
    utilizationData = [{ get date() { return retainedDate(); } }];
    clearRowObservations();
    await change('lou-pickup', '2099-11-20');
    expect(retainedDate).not.toHaveBeenCalled();
    expectNoRows();
    expectBlocked();
    expect(query()[1].enabled).toBe(false);
    utilizationData = reportedRows();
    await change('lou-pickup', '2026-11-20');
    expect(query()[1].enabled).toBe(true);
    expect(rows()).toHaveLength(15);
    expect(rows()[0]).toMatchObject({ fleetCount: 749, rentCount: 739, availableCount: 10, utilization: '98.7%', sourceMonth: 'November 2026', dataStatus: 'reported' });
    await click('lou-preview-form');
    const standalone = pdf.mock.lastCall![0];
    expect(standalone).toMatchObject({ days: 15, dailyRate: 61.29, amount: 919.35, snapshots: [{ reportMonth: 'November 2026', repairDays: 15, fleetCount: 749, rentCount: 739, availableCount: 10, utilization: '98.7%', dataStatus: 'reported' }] });
    await click('lou-final-preview');
    expect(pdf.mock.lastCall![0]).toMatchObject({ louDays: 15, dailyRate: 61.29, louAmount: 919.35, louRecord: standalone, snapshots: standalone.snapshots, sourceNote: standalone.sourceNote });
  });

  it.each([
    { name: 'missing start', extra: { dropOffDate: '' }, direct: {}, id: 'lou-dropoff', value: '', corrected: '2026-11-05', error: 'Enter a valid completed out-of-service period; return date must follow drop-off.' },
    { name: 'missing return', extra: { pickUpDate: '' }, direct: {}, id: 'lou-pickup', value: '', corrected: '2026-11-20', error: 'Enter a valid completed out-of-service period; return date must follow drop-off.' },
    { name: 'impossible start calendar date', extra: { dropOffDate: '2026-02-30' }, direct: {}, id: 'lou-dropoff', value: '2026-02-30', corrected: '2026-11-05', error: 'Enter a valid completed out-of-service period; return date must follow drop-off.' },
    { name: 'impossible return calendar date', extra: { pickUpDate: '2026-11-31' }, direct: {}, id: 'lou-pickup', value: '2026-11-31', corrected: '2026-11-20', error: 'Enter a valid completed out-of-service period; return date must follow drop-off.' },
    { name: 'malformed start', extra: { dropOffDate: 'not-a-date' }, direct: {}, id: 'lou-dropoff', value: 'not-a-date', corrected: '2026-11-05', error: 'Enter a valid completed out-of-service period; return date must follow drop-off.' },
    { name: 'reversed range', extra: { dropOffDate: '2026-11-21' }, direct: {}, id: 'lou-dropoff', value: '2026-11-21', corrected: '2026-11-05', error: 'Enter a valid completed out-of-service period; return date must follow drop-off.' },
    { name: 'zero-day range', extra: { pickUpDate: '2026-11-05' }, direct: {}, id: 'lou-pickup', value: '2026-11-05', corrected: '2026-11-20', error: 'Enter a valid completed out-of-service period; return date must follow drop-off.' },
    { name: 'missing letter date', extra: {}, direct: { letterDate: '' }, id: 'lou-letter-date', value: '', corrected: '2026-12-16', error: 'Enter the letter date.' },
    { name: 'impossible letter calendar date', extra: {}, direct: { letterDate: '2026-12-32' }, id: 'lou-letter-date', value: '2026-12-32', corrected: '2026-12-16', error: 'Enter a valid letter date.' },
    { name: 'return after letter', extra: {}, direct: { letterDate: '2026-11-19' }, id: 'lou-letter-date', value: '2026-11-19', corrected: '2026-12-16', error: 'Return-to-service date cannot follow the letter date; this form is for completed repairs.' },
  ])('suppresses query and all row work for $name from a saved draft, retains the entered value, and accepts correction', async ({ extra, direct, id, value, corrected, error }) => {
    utilizationData = reportedRows(); // Mimic disabled-query cached/placeholder data.
    const locale = vi.spyOn(Date.prototype, 'toLocaleDateString').mockImplementation(() => { throw new Error('Invalid saved ranges must not format utilization rows.'); });
    await mount(louDraft(extra, direct));
    expect(utilizationQuery.mock.calls.every(([, options]) => options.enabled === false)).toBe(true);
    expectNoRows();
    expect(locale).not.toHaveBeenCalled();
    expect(container.textContent).toContain(error);
    expectBlocked();
    const saved = JSON.parse(sessionStorage.getItem('lou_calc_state')!);
    expect(id === 'lou-letter-date' ? saved.directDraft.letterDate : id === 'lou-dropoff' ? saved.dropOffDate : saved.pickUpDate).toBe(value);
    expect(field(id).disabled).toBe(false);
    locale.mockRestore();
    await change(id, corrected);
    expect(field(id).value).toBe(corrected);
    expect(query()[1].enabled).toBe(true);
    expect(rows()).toHaveLength(15);
    expect(field('lou-final-download').disabled).toBe(false);
    expect(field('lou-download-form').disabled).toBe(false);
  });

  it.each(['lou-dropoff', 'lou-pickup', 'lou-letter-date'])('stops reading source rows when %s is cleared interactively and resumes after correction', async id => {
    utilizationData = reportedRows();
    await mount(louDraft());
    const previous = field(id).value;
    clearRowObservations();
    await change(id, '');
    expect(field(id).value).toBe('');
    expect(query()[1].enabled).toBe(false);
    expectNoRows();
    expectBlocked();
    await change(id, previous);
    expect(query()[1].enabled).toBe(true);
    expect(rows()).toHaveLength(15);
    expect(field('lou-final-download').disabled).toBe(false);
  });

  it('accepts return equal to letter date and does not add an arbitrary duration cap to a valid historical period', async () => {
    // This is a valid multi-year completed period, not the invalid 2099 regression.
    await mount(louDraft({ dateOfLoss: '2022-12-01', dropOffDate: '2023-01-01' }, { letterDate: '2026-11-20' }));
    const days = directRepairDays('2023-01-01', '2026-11-20');
    expect(days).toBeGreaterThan(1_000);
    expect(query()).toEqual([{ marketCode: 'DC', dropOff: '2023-01-01', pickUp: '2026-11-20' }, { enabled: true, staleTime: 300_000 }]);
    expect(rows()).toHaveLength(days);
    expect(field('lou-final-download').disabled).toBe(false);
    expect(field('lou-download-form').disabled).toBe(false);
    await click('lou-final-preview');
    expect(pdf).toHaveBeenLastCalledWith(expect.objectContaining({ louDays: days, dailyRate: 61.29, louAmount: directMoney(days * 61.29), louRecord: expect.objectContaining({ days, snapshots: [expect.objectContaining({ repairDays: days, dataStatus: 'unavailable' })] }) }));
  });

  it('still requires a market for querying even when the date range is valid', async () => {
    await mount(louDraft({ claimNumber: 'ZZZ-2026-111111-222222' }));
    expect(query()[0]).toEqual({ marketCode: '', dropOff: '2026-11-05', pickUp: '2026-11-20' });
    expect(query()[1].enabled).toBe(false);
    expect(field('lou-final-download').disabled).toBe(true);
    await change('lou-market', 'DC');
    expect(query()[1].enabled).toBe(true);
    expect(field('lou-final-download').disabled).toBe(false);
  });
});
