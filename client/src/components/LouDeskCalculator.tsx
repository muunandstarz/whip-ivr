import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calculator, ExternalLink, Minimize2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { calculateDeskExpression, MAX_DESK_EXPRESSION_LENGTH } from "@/lib/deskCalculator";

type Popout = { window: Window; host: HTMLDivElement; dispose: () => void };
const keys = ["(", ")", "%", "Clear", "7", "8", "9", "÷", "4", "5", "6", "×", "1", "2", "3", "−", "0", ".", "⌫", "+"];
const keyNames: Record<string, string> = { "÷": "Divide", "×": "Multiply", "−": "Subtract", "+": "Add", "%": "Percent", "⌫": "Backspace", "(": "Open parenthesis", ")": "Close parenthesis", ".": "Decimal point" };

/** Ordinary scratch arithmetic only: never reads, saves or changes the claim. */
export default function LouDeskCalculator() {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [expression, setExpression] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [popout, setPopout] = useState<Popout | null>(null);
  const popupRef = useRef<Popout | null>(null);
  const alive = useRef(true);
  const inlineButton = useRef<HTMLButtonElement>(null);
  const expressionInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const current = popupRef.current;
      popupRef.current = null;
      current?.dispose();
      if (current && !current.window.closed) current.window.close();
    };
  }, []);

  function update(value: string) {
    if (value.length > MAX_DESK_EXPRESSION_LENGTH) {
      setError(`Keep calculations within ${MAX_DESK_EXPRESSION_LENGTH} characters.`);
      return;
    }
    setExpression(value); setResult(""); setError("");
  }
  function calculate() {
    try { setResult(calculateDeskExpression(expression)); setError(""); }
    catch (failure) { setResult(""); setError(failure instanceof Error ? failure.message : "Check the calculation and try again."); }
  }
  function press(key: string) {
    if (key === "Clear") { update(""); return; }
    if (key === "⌫") { update(expression.slice(0, -1)); return; }
    update(expression + (key === "−" ? "-" : key));
  }
  function bringBack() {
    const current = popupRef.current;
    popupRef.current = null;
    current?.dispose();
    setPopout(null); setExpanded(true); setNotice("");
    if (current && !current.window.closed) current.window.close();
  }
  function openPopout() {
    const current = popupRef.current;
    if (current && !current.window.closed) { current.window.focus(); return; }
    let child: Window | null = null;
    try {
      // A user-initiated blank same-origin window, not another app/auth route.
      child = window.open("", "_blank", "popup,width=380,height=640,resizable=yes,scrollbars=yes");
      if (!child) throw new Error("blocked");
      const childWindow = child;
      childWindow.opener = null;
      childWindow.document.title = "Calculator · Claims Desk";
      const viewport = childWindow.document.createElement("meta");
      viewport.name = "viewport"; viewport.content = "width=device-width, initial-scale=1";
      childWindow.document.head.append(viewport);
      for (const source of Array.from(document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel="stylesheet"]'))) {
        const copy = source.cloneNode(true) as HTMLStyleElement | HTMLLinkElement;
        if (source instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = source.href;
        childWindow.document.head.append(copy);
      }
      const syncTheme = () => {
        childWindow.document.documentElement.className = document.documentElement.className;
        childWindow.document.documentElement.style.cssText = document.documentElement.style.cssText;
      };
      syncTheme();
      childWindow.document.body.className = "min-h-screen bg-background p-4 text-foreground";
      const host = childWindow.document.createElement("div");
      childWindow.document.body.append(host);
      const observer = new MutationObserver(syncTheme);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style"] });
      const closed = () => {
        if (popupRef.current?.window !== childWindow) return;
        popupRef.current.dispose(); popupRef.current = null;
        if (alive.current) { setPopout(null); setExpanded(true); setNotice("Your calculation is retained."); }
      };
      childWindow.addEventListener("pagehide", closed);
      childWindow.addEventListener("beforeunload", closed);
      const opened: Popout = { window: childWindow, host, dispose: () => {
        observer.disconnect();
        childWindow.removeEventListener("pagehide", closed);
        childWindow.removeEventListener("beforeunload", closed);
      } };
      popupRef.current = opened; setPopout(opened); setExpanded(false); setNotice("");
      childWindow.focus();
    } catch {
      if (child && !child.closed) child.close();
      setExpanded(true); setNotice("Your browser could not open a separate window. Use the calculator here, or allow pop-ups for Claims Desk.");
    }
  }

  const panel = <section aria-label="Scratch calculator" className="w-full min-w-0 space-y-3 text-card-foreground" onKeyDown={event => {
    if (event.key === "Enter" && event.target === expressionInput.current) { event.preventDefault(); calculate(); }
    if (event.key === "Escape" && event.target === expressionInput.current) { event.preventDefault(); event.stopPropagation(); update(""); }
  }}>
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-sm font-semibold">Calculator</h2>
      {popout ? <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={bringBack}><Minimize2 className="mr-1 h-4 w-4" />Bring back</Button> : <div className="flex items-center gap-1"><Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={openPopout}><ExternalLink className="mr-1 h-4 w-4" />Pop out</Button><Button type="button" variant="ghost" size="icon" className="h-11 w-11" aria-label="Close calculator" onClick={() => setExpanded(false)}><X className="h-4 w-4" /></Button></div>}
    </div>
    {notice && <p role="status" className="text-xs leading-5 text-muted-foreground">{notice}</p>}
    <label htmlFor={`${id}-expression`} className="block text-xs font-medium">Calculation</label>
    <input ref={expressionInput} id={`${id}-expression`} value={expression} onChange={event => update(event.target.value)} inputMode="decimal" autoComplete="off" spellCheck={false} placeholder="e.g. 14 × 57 + 25" aria-describedby={`${id}-help`} className="h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-right font-mono text-base text-foreground" />
    <div className="rounded-md bg-muted/50 p-2 text-right"><span className="text-xs text-muted-foreground">Result</span><output aria-label="Calculator result" aria-live="polite" className="block min-h-7 break-all font-mono text-xl font-semibold">{result || "—"}</output></div>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <div className="grid grid-cols-4 gap-1.5">{keys.map(key => <Button key={key} type="button" variant="outline" className="min-h-11 min-w-0 px-1 text-sm" aria-label={keyNames[key] || key} onClick={() => press(key)}>{key}</Button>)}</div>
    <Button type="button" className="min-h-11 w-full" onClick={calculate}>Calculate =</Button>
    <p id={`${id}-help`} className="text-xs leading-5 text-muted-foreground">Quick math only; enter verified results into the demand yourself. Percent means divide by 100. Enter calculates; Escape clears.</p>
  </section>;

  if (popout) return <><Button ref={inlineButton} type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label="Focus calculator" title="Focus calculator" onClick={openPopout}><Calculator className="h-4 w-4" /></Button>{createPortal(<div className="mx-auto max-w-sm rounded-lg border border-border bg-card p-3">{panel}</div>, popout.host)}</>;
  return <Popover open={expanded} onOpenChange={setExpanded}>
    <PopoverTrigger asChild><Button ref={inlineButton} type="button" variant="outline" size="icon" className="h-8 w-8 shrink-0" aria-label="Calculator" title="Calculator"><Calculator className="h-4 w-4" /></Button></PopoverTrigger>
    <PopoverContent align="end" collisionPadding={8} className="max-h-[min(85dvh,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw-1rem))] overflow-y-auto p-3" onOpenAutoFocus={event => { event.preventDefault(); expressionInput.current?.focus(); }} onCloseAutoFocus={event => { if (popupRef.current) event.preventDefault(); }} onEscapeKeyDown={event => { if (event.target === expressionInput.current) { event.preventDefault(); update(""); } }}>
      {panel}
    </PopoverContent>
  </Popover>;
}
