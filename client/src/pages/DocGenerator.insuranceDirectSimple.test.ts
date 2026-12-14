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

const source = readFileSync('client/src/pages/DocGenerator.tsx', 'utf8');
const isolated = source.slice(source.indexOf('export function LOUCalculatorTab('), source.indexOf('// ─── Tab: Medical Bill Review')).replace('export function', 'function');
const compiled = ts.transpileModule(isolated, { compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
let root: Root, container: HTMLDivElement, dvProps: any, repairProps: any;
let impersonating: any = null;
const user = { id: 1, name: 'Synthetic Admin', email: 'admin@example.test', handlerProfileId: 1 };
const directory = [ { id: 1, name: 'Synthetic Admin', email: 'admin@example.test', extension: '001' }, { id: 2, name: 'Synthetic Handler', email: 'handler@example.test', extension: '012' } ];
const pdf = vi.fn(() => ({ output: () => 'synthetic' }));
const appendPacket = vi.fn(async (_cover: Uint8Array, _file: File): Promise<Uint8Array> => new Uint8Array([37,80,68,70]));
const blank = () => null;
const Field = ({ id, value, onChange, type = 'text', label }: any) => React.createElement('label', null, label, React.createElement('input', { id, type, value, onChange: (event: any) => onChange(event.target.value) }));
const Input = (props: any) => React.createElement('input', props);
const Button = ({ children, asChild, variant, size, ...props }: any) => asChild ? children : React.createElement('button', props, children);
const Panel = ({ children, title }: any) => React.createElement('div', null, React.createElement('h3', null, title), children);
const scope = {
  React, useState, useEffect, useRef, useDocgenPdfUrl, Suspense: React.Suspense, DocGeneratorLoading: blank,
  useAuth: () => ({ user, loading: false }), useImpersonation: () => ({ impersonating }),
  trpc: { handlers: { list: { useQuery: () => ({ data: directory }) } }, lou: { getMarketPricing: { useQuery: () => ({ data: MARKET_PRICING }) }, getUtilRows: { useQuery: () => ({ data: undefined }) } }, docgen: { readInsuranceDirectRepair: { useMutation: () => ({ mutateAsync: vi.fn() }) } } },
  getHandlerExtension: () => null, initialInsuranceDirectDraft, directDemandItems, directMoney, directRepairDays, calculateDirectLou, validateInsuranceDirectDemand, inferInsuranceDirectMarket, isFullWhipClaimNumber, buildDvReportReference, dvReportConflicts, findLouVehicleRate, louRateSourceLabel,
  summarizeLouUtilizationRows: () => [], louUtilizationSourceNote: () => 'Synthetic source', louUtilizationReconciliation: () => 'Synthetic reconciliation', formatLouUtilization: (value: any) => `${value}%`,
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

beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; sessionStorage.clear(); impersonating = null; pdf.mockClear(); appendPacket.mockClear(); dvProps = null; repairProps = null; container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container); Element.prototype.scrollIntoView = vi.fn(); URL.createObjectURL = vi.fn(() => 'blob:synthetic-packet'); URL.revokeObjectURL = vi.fn(); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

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
