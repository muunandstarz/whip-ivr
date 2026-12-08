import React, { useCallback, useRef, useState } from "react";
import { CirclePlay, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export type AvowWalkthroughKind = "total_loss" | "standalone";
const walkthroughs = {
  total_loss: { id: "total-loss", title: "Total Loss Settlement & AvowPrint", duration: "5:38", description: "Collect sources first, review CCC values, add both owners and follow the signed packet into Team completed." },
  standalone: { id: "standalone", title: "Standalone AvowPrint", duration: "3:25", description: "Upload a PDF, place fields, complete signing and retrieve the signed PDF and audit record as another handler." },
} as const;

/** Quick help only: no navigation, draft changes, signing calls or Academy credit. */
export function AvowWalkthrough({ kind }: { kind: AvowWalkthroughKind }) {
  const help = walkthroughs[kind];
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const base = `/api/avowprint/walkthroughs/${help.id}`;
  const setVideo = useCallback((node: HTMLVideoElement | null) => {
    if (video.current && video.current !== node) video.current.pause();
    video.current = node;
  }, []);
  function changeOpen(next: boolean) {
    if (!next) video.current?.pause();
    setFailed(false);
    setOpen(next);
  }
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" className="gap-2 border-blue-200 bg-blue-50 text-blue-950 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100 dark:hover:bg-blue-900/50">
        <CirclePlay className="h-4 w-4 shrink-0" aria-hidden="true" />
        Watch walkthrough <span className="text-xs opacity-75">{help.duration}</span>
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto p-4 sm:max-w-5xl sm:p-6" onOpenAutoFocus={event => {
      event.preventDefault();
      video.current?.focus();
    }}>
      <DialogHeader className="pr-7 text-left">
        <DialogTitle>{help.title} walkthrough</DialogTitle>
        <DialogDescription>{help.description} Close the video to return to the same file and your unsaved work.</DialogDescription>
      </DialogHeader>
      {open && <video ref={setVideo} controls playsInline preload="metadata" tabIndex={0} aria-label={`${help.title} video walkthrough`} className="max-h-[65dvh] w-full rounded-lg bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" src={`${base}/video`} onError={() => setFailed(true)} onLoadedData={() => setFailed(false)}>
        <track kind="captions" src={`${base}/captions`} srcLang="en" label="English" default />
        Your browser does not support this video. Read the walkthrough transcript below.
      </video>}
      {failed && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
        <p className="min-w-0 flex-1">The walkthrough could not load. Check your connection and retry.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => { setFailed(false); video.current?.load(); }}><RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />Retry video</Button>
      </div>}
      <p className="text-xs text-muted-foreground">Use the video’s controls for playback, captions, speed and fullscreen. <a className="rounded underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring" href={`${base}/transcript`} target="_blank" rel="noopener noreferrer">Read transcript<span className="sr-only"> (opens in a new tab)</span></a></p>
    </DialogContent>
  </Dialog>;
}
