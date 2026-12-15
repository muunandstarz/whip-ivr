import React from "react";
import { useLocation, useRoute } from "wouter";
import WhipLayout from "@/components/WhipLayout";
import { AvowBrand } from "@/components/avowprint/AvowBrand";
import { AvowNativeWorkspace } from "@/components/avowprint/AvowNativeWorkspace";
import { lazyAvowTool } from "@/components/avowprint/lazyAvowTool";
import "./AvowPrint.css";
import "@/components/avowprint/AvowCompactEditor.css";

// Opening the native library must not download the editor or TL preparation.
// Keep this identity stable across loading and native account/document updates.
const AvowEditor = lazyAvowTool("Saved file editor", () => import("./AvowPrint").then(module => ({ default: module.AvowEditor })));

export default function AvowStandalone() {
  const [, params] = useRoute("/avowprint/:id");
  const [, navigate] = useLocation();
  return <WhipLayout><main className="avow-app min-w-0"><header className="avow-masthead"><AvowBrand /><p className="avow-masthead__label"><span className="avow-masthead__dot" aria-hidden="true" />Documents &amp; signatures</p></header><div className="avow-app__body"><AvowNativeWorkspace kind="standalone" id={params?.id} onOpen={id => navigate(`/avowprint/${id}`)} onBack={kind => navigate(kind === "total_loss" ? "/doc-generator?tab=tl-settlement" : "/avowprint")} Editor={AvowEditor} /></div></main></WhipLayout>;
}
