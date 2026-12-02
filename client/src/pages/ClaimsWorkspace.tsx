import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { format } from "date-fns";
import {
  Archive,
  ArrowRight,
  Bell,
  Bold,
  BookOpen,
  Car,
  Check,
  CheckCircle2,
  CircleDot,
  Clock3,
  Copy,
  FileDown,
  Highlighter,
  Italic,
  ListChecks,
  Map as MapIcon,
  MapPin,
  NotebookPen,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  StickyNote,
  Target,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import { useAuth } from "@/_core/hooks/useAuth";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import {
  emptyNote,
  sanitizeNoteHtml,
  notePlainText,
  taskBuckets,
  tomorrowMorning,
  useWorkspaceNote,
  copyWorkspaceText,
  pointerPosition,
} from "./ClaimsWorkspace.helpers";
import { MapView } from "@/components/Map";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";

type VehicleKind =
  | "sedan"
  | "suv"
  | "van"
  | "truck"
  | "motorcycle"
  | "bicycle"
  | "pedestrian";
type RoadLayout =
  | "straight"
  | "three_way"
  | "four_way"
  | "parking_lot"
  | "highway"
  | "roundabout";
type SceneVehicle = {
  id: string;
  kind: VehicleKind;
  label: string;
  x: number;
  y: number;
  rotation: number;
  color: string;
};
type SceneMark = {
  id: string;
  kind: "stop" | "light" | "crosswalk" | "impact" | "arrow" | "note";
  x: number;
  y: number;
  text?: string;
  rotation?: number;
};
type RoadLabel = {
  id: string;
  text: string;
  x: number;
  y: number;
  rotation?: number;
};
type Stroke = { id: string; points: Array<{ x: number; y: number }> };
type SceneData = {
  [key: string]: unknown;
  vehicles: SceneVehicle[];
  marks: SceneMark[];
  roadLabels: RoadLabel[];
  strokes: Stroke[];
};

const STATE_OPTIONS = ["MD", "VA", "PA", "FL", "IL", "GA", "MA", "TX"];
const ROAD_LAYOUTS: Array<{ value: RoadLayout; label: string }> = [
  { value: "straight", label: "Straight roadway" },
  { value: "three_way", label: "3-way intersection" },
  { value: "four_way", label: "4-way intersection" },
  { value: "parking_lot", label: "Parking lot" },
  { value: "highway", label: "Highway" },
  { value: "roundabout", label: "Roundabout" },
];
const VEHICLE_KINDS: Array<{
  value: VehicleKind;
  label: string;
  color: string;
}> = [
  { value: "sedan", label: "Sedan", color: "#2867b2" },
  { value: "suv", label: "SUV", color: "#6a4ab5" },
  { value: "van", label: "Van", color: "#f4a51c" },
  { value: "truck", label: "Truck", color: "#7d8796" },
  { value: "motorcycle", label: "Motorcycle", color: "#ec5a3c" },
  { value: "bicycle", label: "Bicycle", color: "#20a978" },
  { value: "pedestrian", label: "Pedestrian", color: "#171b31" },
];
const DEFAULT_SCENE: SceneData = {
  vehicles: [],
  marks: [],
  roadLabels: [],
  strokes: [],
};

function getSceneData(raw: unknown): SceneData {
  const candidate = raw as Partial<SceneData> | null;
  return {
    ...candidate,
    vehicles: Array.isArray(candidate?.vehicles) ? candidate!.vehicles : [],
    marks: Array.isArray(candidate?.marks) ? candidate!.marks : [],
    roadLabels: Array.isArray(candidate?.roadLabels)
      ? candidate!.roadLabels
      : [],
    strokes: Array.isArray(candidate?.strokes) ? candidate!.strokes : [],
  };
}

function priorityClass(priority: string) {
  if (priority === "urgent")
    return "bg-destructive/10 text-destructive border-destructive/40";
  if (priority === "high")
    return "bg-accent text-accent-foreground border-border";
  return "bg-muted text-muted-foreground text-muted-foreground border-border";
}

export function TaskBucket({
  title,
  tasks,
  onComplete,
  onSnooze,
}: {
  title: string;
  tasks: any[];
  onComplete: (id: number) => void;
  onSnooze: (id: number) => void;
}) {
  return (
    <Card className="shadow-sm border-border">
      <CardHeader className="pb-3 flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle className="text-sm">{title}</CardTitle>
          <CardDescription className="text-xs mt-0.5">
            {tasks.length} {tasks.length === 1 ? "task" : "tasks"}
          </CardDescription>
        </div>
        <Badge variant="outline" className="text-xs">
          {tasks.length}
        </Badge>
      </CardHeader>
      <CardContent className="space-y-2">
        {tasks.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3">
            Nothing here yet.
          </p>
        ) : (
          tasks.map(task => (
            <div
              key={task.id}
              className="rounded-lg border border-border bg-card text-card-foreground p-3 group"
            >
              <div className="flex items-start gap-2">
                <button
                  onClick={() => onComplete(task.id)}
                  className="mt-0.5 h-4 w-4 rounded border border-border hover:border-[#6750c8] hover:bg-accent transition-colors"
                  aria-label={`Complete ${task.title}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-tight line-clamp-2">
                    {task.title}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-muted-foreground">
                    {task.dueAt && (
                      <>
                        <Clock3 className="h-3 w-3" />
                        {format(new Date(task.dueAt), "MMM d, h:mm a")}
                      </>
                    )}
                    <Badge
                      variant="outline"
                      className={`h-4 px-1 text-[9px] ${priorityClass(task.priority)}`}
                    >
                      {task.priority}
                    </Badge>
                  </div>
                </div>
                <button
                  className="p-1 text-muted-foreground hover:text-foreground"
                  onClick={() => onSnooze(task.id)}
                  aria-label={`Snooze ${task.title}`}
                >
                  <Bell className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

export function RichEditor({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState("#fff59d");
  const selection = useRef<Range | null>(null);
  const rememberSelection = () => {
    const active = window.getSelection();
    if (active?.rangeCount && editor.current?.contains(active.anchorNode))
      selection.current = active.getRangeAt(0).cloneRange();
  };
  useEffect(() => {
    const safe = sanitizeNoteHtml(value);
    if (editor.current && editor.current.innerHTML !== safe)
      editor.current.innerHTML = safe;
  }, [value]);
  const run = (command: string, argument?: string) => {
    editor.current?.focus();
    if (
      selection.current &&
      editor.current?.contains(selection.current.commonAncestorContainer)
    ) {
      const active = window.getSelection();
      active?.removeAllRanges();
      active?.addRange(selection.current);
    }
    document.execCommand(command, false, argument);
    onChange(sanitizeNoteHtml(editor.current?.innerHTML ?? ""));
    rememberSelection();
  };
  return (
    <div className="rounded-xl border border-border overflow-hidden bg-card text-card-foreground shadow-sm">
      <div
        role="toolbar"
        aria-label="Note formatting"
        className="flex flex-wrap items-center gap-1 border-b bg-muted text-muted-foreground p-2"
      >
        {[
          { command: "undo", label: "Undo", Icon: Undo2 },
          { command: "bold", label: "Bold", Icon: Bold },
          { command: "italic", label: "Italic", Icon: Italic },
          {
            command: "insertUnorderedList",
            label: "Bulleted list",
            Icon: ListChecks,
          },
        ].map(({ command, label, Icon }) => (
          <Button
            key={command}
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onMouseDown={e => e.preventDefault()}
            onClick={() => run(command)}
            aria-label={label}
          >
            <Icon className="h-4 w-4" />
          </Button>
        ))}
        <label className="inline-flex items-center gap-1.5 text-xs">
          Highlight color
          <input
            aria-label="Highlight color"
            type="color"
            value={highlight}
            onChange={event => setHighlight(event.target.value)}
            className="h-8 w-8 rounded border border-border"
          />
        </label>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onMouseDown={e => e.preventDefault()}
          onClick={() => run("hiliteColor", highlight)}
          aria-label="Highlight selection"
        >
          <Highlighter className="h-4 w-4" />
        </Button>
      </div>
      <div
        ref={editor}
        role="textbox"
        aria-label="Claim note body"
        aria-multiline="true"
        aria-readonly={disabled}
        contentEditable={!disabled}
        suppressContentEditableWarning
        spellCheck
        className="min-h-[300px] p-4 sm:p-6 text-[15px] leading-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring prose dark:prose-invert max-w-none break-words"
        onKeyUp={rememberSelection}
        onMouseUp={rememberSelection}
        onInput={e => onChange(sanitizeNoteHtml(e.currentTarget.innerHTML))}
        onPaste={event => {
          event.preventDefault();
          document.execCommand(
            "insertText",
            false,
            event.clipboardData.getData("text/plain")
          );
          onChange(sanitizeNoteHtml(editor.current?.innerHTML ?? ""));
        }}
      />
    </div>
  );
}

function RoadBackground({ layout }: { layout: RoadLayout }) {
  if (layout === "roundabout")
    return (
      <>
        <rect width="100%" height="100%" fill="#dce8d7" />
        <circle cx="50%" cy="50%" r="25%" fill="#48515d" />
        <circle cx="50%" cy="50%" r="12%" fill="#759369" />
        <path d="M0 50 H100 M50 0 V100" stroke="#48515d" strokeWidth="18" />
        <circle
          cx="50%"
          cy="50%"
          r="20%"
          fill="none"
          stroke="white"
          strokeWidth="1"
          strokeDasharray="3 2"
        />
      </>
    );
  if (layout === "parking_lot")
    return (
      <>
        <rect width="100%" height="100%" fill="#626b77" />
        {Array.from({ length: 14 }).map((_, i) => (
          <path
            key={i}
            d={`M${i * 9 - 15} 8 L${i * 9 + 10} 92`}
            stroke="white"
            strokeWidth="0.7"
            opacity=".8"
          />
        ))}
      </>
    );
  if (layout === "highway")
    return (
      <>
        <rect width="100%" height="100%" fill="#52606e" />
        <path
          d="M0 33 H100 M0 66 H100"
          stroke="white"
          strokeWidth="0.8"
          strokeDasharray="4 3"
        />
        <path d="M0 50 H100" stroke="#d9b35c" strokeWidth="1.5" />
      </>
    );
  if (layout === "straight")
    return (
      <>
        <rect width="100%" height="100%" fill="#53606d" />
        <path
          d="M0 50 H100"
          stroke="white"
          strokeWidth="1"
          strokeDasharray="4 3"
        />
        <path
          d="M0 46 H100 M0 54 H100"
          stroke="white"
          strokeWidth=".4"
          opacity=".5"
        />
      </>
    );
  return (
    <>
      <rect width="100%" height="100%" fill="#dbe7d4" />
      <path d="M0 36 H100 V64 H0 Z" fill="#515e6d" />
      <path d="M36 0 H64 V100 H36 Z" fill="#515e6d" />
      {layout === "three_way" && (
        <rect x="0" y="36" width="37" height="28" fill="#dbe7d4" />
      )}
      <path
        d="M0 50 H100 M50 0 V100"
        stroke="white"
        strokeWidth=".9"
        strokeDasharray="4 3"
      />
      <path
        d="M0 46 H100 M0 54 H100 M46 0 V100 M54 0 V100"
        stroke="white"
        strokeWidth=".35"
        opacity=".45"
      />
    </>
  );
}

function VehicleShape({ vehicle }: { vehicle: SceneVehicle }) {
  const x = vehicle.x;
  const y = vehicle.y;
  if (vehicle.kind === "pedestrian")
    return (
      <g transform={`translate(${x} ${y}) rotate(${vehicle.rotation})`}>
        <circle cx="0" cy="-3" r="2" fill={vehicle.color} />
        <path
          d="M0 -1 L0 5 M-3 1 L3 1 M-2 9 L0 5 L2 9"
          fill="none"
          stroke={vehicle.color}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </g>
    );
  if (vehicle.kind === "bicycle")
    return (
      <g transform={`translate(${x} ${y}) rotate(${vehicle.rotation})`}>
        <circle
          cx="-4"
          cy="3"
          r="3"
          fill="none"
          stroke={vehicle.color}
          strokeWidth="1.4"
        />
        <circle
          cx="4"
          cy="3"
          r="3"
          fill="none"
          stroke={vehicle.color}
          strokeWidth="1.4"
        />
        <path
          d="M-4 3 L0 -3 L4 3 L-1 3 L2 -5"
          fill="none"
          stroke={vehicle.color}
          strokeWidth="1.3"
        />
      </g>
    );
  if (vehicle.kind === "motorcycle")
    return (
      <g transform={`translate(${x} ${y}) rotate(${vehicle.rotation})`}>
        <rect
          x="-1.4"
          y="-7"
          width="2.8"
          height="14"
          rx="1.4"
          fill={vehicle.color}
          stroke="white"
          strokeWidth=".6"
        />
        <circle cx="0" cy="-4.6" r="1.7" fill="#d8e7f1" />
        <rect x="-3" y="-1" width="6" height="1.8" rx=".7" fill="#25303e" />
        <circle cx="0" cy="4.6" r="1.6" fill="#25303e" />
      </g>
    );
  const width =
    vehicle.kind === "truck"
      ? 13
      : vehicle.kind === "van"
        ? 12
        : vehicle.kind === "suv"
          ? 11.5
          : 10.5;
  const height =
    vehicle.kind === "truck"
      ? 22
      : vehicle.kind === "van" || vehicle.kind === "suv"
        ? 20
        : 18;
  const halfW = width / 2;
  const halfH = height / 2;
  const isTruck = vehicle.kind === "truck";
  return (
    <g transform={`translate(${x} ${y}) rotate(${vehicle.rotation})`}>
      <path
        d={
          isTruck
            ? `M${-halfW} ${-halfH + 7} Q${-halfW} ${-halfH + 2} ${-halfW + 4} ${-halfH + 1} H${halfW - 4} Q${halfW} ${-halfH + 2} ${halfW} ${-halfH + 7} V${halfH - 2} Q${halfW} ${halfH} ${halfW - 2} ${halfH} H${-halfW + 2} Q${-halfW} ${halfH} ${-halfW} ${halfH - 2} Z`
            : `M0 ${-halfH} C${halfW - 1} ${-halfH} ${halfW} ${-halfH + 3} ${halfW} ${-halfH + 6} V${halfH - 3} Q${halfW} ${halfH} ${halfW - 3} ${halfH} H${-halfW + 3} Q${-halfW} ${halfH} ${-halfW} ${halfH - 3} V${-halfH + 6} C${-halfW} ${-halfH + 3} ${-halfW + 1} ${-halfH} 0 ${-halfH} Z`
        }
        fill={vehicle.color}
        stroke="white"
        strokeWidth=".8"
      />
      {isTruck ? (
        <>
          <rect
            x={-halfW + 1.5}
            y={-halfH + 2.2}
            width={width - 3}
            height="5.7"
            rx="1"
            fill="#c8e1f1"
            opacity=".9"
          />
          <rect
            x={-halfW + 1.3}
            y="-1"
            width={width - 2.6}
            height={halfH}
            rx=".7"
            fill="#586472"
            opacity=".55"
          />
        </>
      ) : (
        <>
          <path
            d={`M${-halfW + 1.5} ${-halfH + 5} Q0 ${-halfH + 1.8} ${halfW - 1.5} ${-halfH + 5} V-1 H${-halfW + 1.5} Z`}
            fill="#c8e1f1"
            opacity=".95"
          />
          <path
            d={`M${-halfW + 1.5} 1 H${halfW - 1.5} V${halfH - 3} H${-halfW + 1.5} Z`}
            fill="#8095a8"
            opacity=".58"
          />
        </>
      )}
      <rect
        x={-halfW - 0.65}
        y={-halfH + 3.3}
        width="1.25"
        height="4"
        rx=".5"
        fill="#24313e"
      />
      <rect
        x={halfW - 0.6}
        y={-halfH + 3.3}
        width="1.25"
        height="4"
        rx=".5"
        fill="#24313e"
      />
      <rect
        x={-halfW - 0.65}
        y={halfH - 7.3}
        width="1.25"
        height="4"
        rx=".5"
        fill="#24313e"
      />
      <rect
        x={halfW - 0.6}
        y={halfH - 7.3}
        width="1.25"
        height="4"
        rx=".5"
        fill="#24313e"
      />
      <path
        d={`M${-halfW + 2} ${-halfH + 1.2} H${halfW - 2}`}
        stroke="#f9f4bf"
        strokeWidth="1"
        strokeLinecap="round"
      />
      <path
        d={`M${-halfW + 2} ${halfH - 1.2} H${halfW - 2}`}
        stroke="#ee6954"
        strokeWidth="1"
        strokeLinecap="round"
      />
    </g>
  );
}

export function SceneSvg({
  layout,
  scene,
  showRoad = true,
  pan = false,
  drawing = false,
  selectedVehicleId,
  onPointer,
  onItemPointerDown,
}: {
  layout: RoadLayout;
  scene: SceneData;
  showRoad?: boolean;
  pan?: boolean;
  drawing?: boolean;
  selectedVehicleId: string | null;
  onPointer: (event: React.PointerEvent<SVGSVGElement>) => void;
  onItemPointerDown: (
    event: React.PointerEvent<SVGGElement>,
    collection: "vehicles" | "marks" | "roadLabels",
    id: string,
    rotate?: boolean
  ) => void;
}) {
  return (
    <svg
      id="claims-scene-svg"
      aria-label="Accident scene diagram"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="w-full h-full select-none"
      style={{
        pointerEvents: !showRoad && !drawing ? "none" : "auto",
        touchAction: "none",
      }}
      onPointerDown={onPointer}
      onPointerMove={onPointer}
      onPointerUp={onPointer}
      onPointerCancel={onPointer}
      onLostPointerCapture={onPointer}
    >
      {showRoad && <RoadBackground layout={layout} />}
      {scene.marks.map(mark => (
        <g
          key={mark.id}
          style={{ pointerEvents: pan ? "none" : "auto" }}
          className="cursor-grab"
          onPointerDown={event => onItemPointerDown(event, "marks", mark.id)}
          transform={`translate(${mark.x} ${mark.y}) rotate(${mark.rotation ?? 0})`}
        >
          {mark.kind === "stop" && (
            <>
              <polygon
                points="0,-4 3,-3 4,0 3,3 0,4 -3,3 -4,0 -3,-3"
                fill="#df4444"
              />
              <text x="0" y="1.2" textAnchor="middle" fontSize="2" fill="white">
                STOP
              </text>
            </>
          )}
          {mark.kind === "light" && (
            <>
              <rect x="-2" y="-5" width="4" height="10" rx="1" fill="#202a36" />
              {["#ef4444", "#facc15", "#22c55e"].map((color, index) => (
                <circle key={color} cy={-3 + index * 3} r="1" fill={color} />
              ))}
            </>
          )}
          {mark.kind === "crosswalk" && (
            <path
              d="M-8 0 H8"
              stroke="white"
              strokeWidth="3"
              strokeDasharray="1 1"
            />
          )}
          {mark.kind === "impact" && (
            <>
              <circle r="4" fill="#ef4444" />
              <path
                d="M-5 -5 L5 5 M5 -5 L-5 5"
                stroke="white"
                strokeWidth="1"
              />
            </>
          )}
          {mark.kind === "arrow" && (
            <path
              d="M-7 0 H6 M2 -4 L6 0 L2 4"
              fill="none"
              stroke="#e8b023"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {mark.kind === "note" && (
            <text
              fontSize="3"
              fill="#171b31"
              stroke="white"
              strokeWidth=".4"
              paintOrder="stroke"
            >
              {mark.text || "Note"}
            </text>
          )}
        </g>
      ))}
      {scene.strokes.map(stroke => (
        <polyline
          key={stroke.id}
          points={stroke.points.map(p => `${p.x},${p.y}`).join(" ")}
          fill="none"
          stroke="#a78bfa"
          strokeWidth=".7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {scene.roadLabels.map(label => (
        <g
          key={label.id}
          style={{ pointerEvents: pan ? "none" : "auto" }}
          className="cursor-grab"
          onPointerDown={event =>
            onItemPointerDown(event, "roadLabels", label.id)
          }
          transform={`translate(${label.x} ${label.y}) rotate(${label.rotation ?? 0})`}
        >
          <rect
            x={-Math.max(11, label.text.length * 1.2)}
            y="-3.4"
            width={Math.max(22, label.text.length * 2.4)}
            height="6.8"
            rx="1.5"
            fill="rgba(15,23,42,.88)"
          />
          <text
            textAnchor="middle"
            y="1.25"
            fontSize="3"
            fill="white"
            fontWeight="700"
          >
            {label.text}
          </text>
        </g>
      ))}
      {scene.vehicles.map(vehicle => (
        <g
          key={vehicle.id}
          style={{ pointerEvents: pan ? "none" : "auto" }}
          className="cursor-grab active:cursor-grabbing"
        >
          <g
            onPointerDown={event =>
              onItemPointerDown(event, "vehicles", vehicle.id)
            }
          >
            <VehicleShape vehicle={vehicle} />
            <text
              x={vehicle.x}
              y={vehicle.y + 13}
              textAnchor="middle"
              fontSize="2.6"
              fill="#172033"
              fontWeight="600"
              stroke="white"
              strokeWidth=".7"
              paintOrder="stroke"
            >
              {vehicle.label}
            </text>
          </g>
          {selectedVehicleId === vehicle.id && !pan && (
            <g
              transform={`translate(${vehicle.x} ${vehicle.y}) rotate(${vehicle.rotation}) translate(0 -17)`}
              onPointerDown={event =>
                onItemPointerDown(event, "vehicles", vehicle.id, true)
              }
              className="cursor-crosshair"
            >
              <circle r="4" fill="#6d28d9" stroke="white" strokeWidth=".8" />
              <text
                textAnchor="middle"
                y="1.4"
                fontSize="4"
                fill="white"
                fontWeight="700"
              >
                ↻
              </text>
              <path
                d="M0 4 V8"
                stroke="#a78bfa"
                strokeWidth=".7"
                strokeDasharray="1.3 1"
              />
            </g>
          )}
        </g>
      ))}
    </svg>
  );
}

export function AccidentWorkspace({ scenes }: { scenes: any[] }) {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const saveScene = trpc.claimsWorkspace.saveScene.useMutation();
  const analyze = trpc.kb.analyzeFault.useMutation();
  const [selectedSceneId, setSelectedSceneId] = useState<number | null>(
    scenes[0]?.id ?? null
  );
  const selectedScene =
    scenes.find(scene => scene.id === selectedSceneId) ?? null;
  const [title, setTitle] = useState(
    selectedScene?.title ?? "Accident analysis"
  );
  const [version, setVersion] = useState(
    selectedScene?.versionLabel ?? "My Analysis"
  );
  const [state, setState] = useState(selectedScene?.state ?? "");
  const [location, setLocation] = useState(selectedScene?.lossLocation ?? "");
  const [layout, setLayout] = useState<RoadLayout>(
    (selectedScene?.roadLayout as RoadLayout) ?? "four_way"
  );
  const [scene, setScene] = useState<SceneData>(
    getSceneData(selectedScene?.sceneData)
  );
  const [mode, setMode] = useState<"diagram" | "map">("diagram");
  const [tool, setTool] = useState<"select" | "draw" | "pan">("select");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    null
  );
  const [narrative, setNarrative] = useState("");
  const [folNarrative, setFolNarrative] = useState("");
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [sceneError, setSceneError] = useState("");
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const mapRef = useRef<google.maps.Map | null>(null);
  const mapListener = useRef<google.maps.MapsEventListener | null>(null);
  const hydrated = useRef<number | "new" | null>(null);
  const generation = useRef(0);
  const baseline = useRef("");
  const mounted = useRef(true);
  const activePointer = useRef<{
    pointerId: number;
    collection?: "vehicles" | "marks" | "roadLabels";
    id: string;
    rotate?: boolean;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const snapshot = {
    id: selectedSceneId ?? undefined,
    title: title.trim() || "Accident analysis",
    versionLabel: version,
    state: state || null,
    lossLocation: location || null,
    roadLayout: layout,
    sceneData: {
      ...scene,
      workpad: {
        ...((scene.workpad as object) ?? {}),
        narrative,
        folNarrative,
        analysis: analysisResult,
      },
    },
    analysisNotes: narrative || null,
  };
  const current = useRef(snapshot);
  current.current = snapshot;
  const dirty = baseline.current !== JSON.stringify(snapshot);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty || saving || analyzing) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving, analyzing]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      mapListener.current?.remove();
    };
  }, []);
  useEffect(() => {
    if (
      (selectedSceneId !== null && hydrated.current === selectedSceneId) ||
      (selectedSceneId === null && hydrated.current === "new")
    )
      return;
    if (!selectedScene) {
      if (hydrated.current === null && scenes[0]) {
        setSelectedSceneId(scenes[0].id);
        return;
      }
      return;
    }
    const restored = getSceneData(selectedScene.sceneData);
    const workpad = restored.workpad as
      | { narrative?: string; folNarrative?: string; analysis?: unknown }
      | undefined;
    const driver =
      typeof workpad?.narrative === "string"
        ? workpad.narrative
        : (selectedScene.analysisNotes ?? "");
    const facts =
      typeof workpad?.folNarrative === "string" ? workpad.folNarrative : "";
    const result = workpad?.analysis ?? null;
    setTitle(selectedScene.title);
    setVersion(selectedScene.versionLabel);
    setState(selectedScene.state ?? "");
    setLocation(selectedScene.lossLocation ?? "");
    setLayout(selectedScene.roadLayout as RoadLayout);
    setScene(restored);
    setNarrative(driver);
    setFolNarrative(facts);
    setAnalysisResult(result);
    setSelectedVehicleId(null);
    setSceneError("");
    hydrated.current = selectedScene.id;
    generation.current++;
    activePointer.current = null;
    baseline.current = JSON.stringify({
      id: selectedScene.id,
      title: selectedScene.title,
      versionLabel: selectedScene.versionLabel,
      state: selectedScene.state ?? null,
      lossLocation: selectedScene.lossLocation ?? null,
      roadLayout: selectedScene.roadLayout,
      sceneData: {
        ...restored,
        workpad: {
          ...((restored.workpad as object) ?? {}),
          narrative: driver,
          folNarrative: facts,
          analysis: result,
        },
      },
      analysisNotes: driver || null,
    });
  }, [selectedSceneId, selectedScene, scenes]);
  const selectScene = (value: string) => {
    if (
      saving ||
      analyzing ||
      (dirty &&
        !window.confirm(
          "Discard unsaved scene changes? Save this version first to keep them."
        ))
    )
      return;
    generation.current++;
    activePointer.current = null;
    if (value === "new") {
      hydrated.current = "new";
      setSelectedSceneId(null);
      setTitle("Accident analysis");
      setVersion("My Analysis");
      setState("");
      setLocation("");
      setLayout("four_way");
      setScene(DEFAULT_SCENE);
      setNarrative("");
      setFolNarrative("");
      setAnalysisResult(null);
      setSelectedVehicleId(null);
      setSceneError("");
      baseline.current = "";
    } else {
      hydrated.current = null;
      setSelectedSceneId(Number(value));
    }
  };

  const addVehicle = (kind: VehicleKind) => {
    const entry = VEHICLE_KINDS.find(vehicle => vehicle.value === kind)!;
    const vehicle = {
      id: crypto.randomUUID(),
      kind,
      label: kind === "sedan" ? "IV" : "CV",
      x: 50,
      y: 50,
      rotation: 0,
      color: entry.color,
    };
    setScene(current => ({
      ...current,
      vehicles: [...current.vehicles, vehicle],
    }));
    setSelectedVehicleId(vehicle.id);
  };
  const addMark = (kind: SceneMark["kind"]) =>
    setScene(current => ({
      ...current,
      marks: [
        ...current.marks,
        {
          id: crypto.randomUUID(),
          kind,
          x: 50,
          y: 45,
          text: kind === "note" ? "Witness" : undefined,
        },
      ],
    }));
  const addRoadLabel = () =>
    setScene(current => ({
      ...current,
      roadLabels: [
        ...current.roadLabels,
        { id: crypto.randomUUID(), text: "Main St", x: 50, y: 18 },
      ],
    }));
  const positionFor = (event: React.PointerEvent, svg: SVGSVGElement) =>
    pointerPosition(event.clientX, event.clientY, svg.getBoundingClientRect());
  const beginItemPointer = (
    event: React.PointerEvent<SVGGElement>,
    collection: "vehicles" | "marks" | "roadLabels",
    id: string,
    rotate = false
  ) => {
    if (saving || analyzing || tool === "pan" || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const svg = event.currentTarget.ownerSVGElement;
    const item = scene[collection].find(item => item.id === id);
    if (!svg || !item) return;
    const position = positionFor(event, svg);
    activePointer.current = {
      pointerId: event.pointerId,
      collection,
      id,
      rotate,
      offsetX: item.x - position.x,
      offsetY: item.y - position.y,
    };
    if (collection === "vehicles") setSelectedVehicleId(id);
    svg.setPointerCapture(event.pointerId);
  };
  const handlePointer = (event: React.PointerEvent<SVGSVGElement>) => {
    if (
      (saving || analyzing) &&
      (event.type === "pointerdown" || event.type === "pointermove")
    )
      return;
    const position = positionFor(event, event.currentTarget);
    if (event.type === "pointerdown" && event.button === 0 && tool === "draw") {
      const id = crypto.randomUUID();
      activePointer.current = {
        pointerId: event.pointerId,
        id,
        offsetX: 0,
        offsetY: 0,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setScene(current => ({
        ...current,
        strokes: [...current.strokes, { id, points: [position] }],
      }));
      return;
    }
    const active = activePointer.current;
    if (!active || active.pointerId !== event.pointerId) return;
    if (
      ["pointerup", "pointercancel", "lostpointercapture"].includes(event.type)
    ) {
      activePointer.current = null;
      if (event.currentTarget.hasPointerCapture?.(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    if (event.type !== "pointermove" || saving || analyzing) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setScene(current => {
      if (!active.collection)
        return {
          ...current,
          strokes: current.strokes.map(stroke =>
            stroke.id === active.id
              ? { ...stroke, points: [...stroke.points, position] }
              : stroke
          ),
        };
      const items = current[active.collection].map(item => {
        if (item.id !== active.id) return item;
        if (active.rotate) {
          const rotation =
            ((Math.atan2(
              (position.y - item.y) * rect.height,
              (position.x - item.x) * rect.width
            ) *
              180) /
              Math.PI +
              450) %
            360;
          return { ...item, rotation: Math.round(rotation) };
        }
        return {
          ...item,
          x: Math.max(0, Math.min(100, position.x + active.offsetX)),
          y: Math.max(0, Math.min(100, position.y + active.offsetY)),
        };
      });
      return { ...current, [active.collection]: items };
    });
  };
  const saveInFlight = useRef(false);
  const save = async () => {
    if (saveInFlight.current) return false;
    saveInFlight.current = true;
    setSaving(true);
    setSceneError("");
    const token = generation.current;
    const payload = current.current;
    try {
      const result = await saveScene.mutateAsync(payload);
      if (!mounted.current || token !== generation.current) return false;
      if (result.created) {
        hydrated.current = result.id;
        setSelectedSceneId(result.id);
      }
      baseline.current = JSON.stringify({ ...payload, id: result.id });
      await utils.claimsWorkspace.dashboard.invalidate();
      if (!mounted.current || token !== generation.current) return false;
      toast.success("Scene saved");
      return true;
    } catch (cause) {
      if (mounted.current && token === generation.current) {
        const message =
          cause instanceof Error
            ? cause.message
            : "Scene could not be saved. Your edits are still here.";
        setSceneError(message);
        toast.error(message);
      }
      return false;
    } finally {
      saveInFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  const exportSvg = () => {
    const svg = document.getElementById("claims-scene-svg");
    if (!svg) return;
    const blob = new Blob(
      [`<?xml version="1.0" encoding="UTF-8"?>${svg.outerHTML}`],
      { type: "image/svg+xml" }
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${title || "accident-scene"}.svg`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const geocodeSequence = useRef(0);
  useEffect(
    () => () => {
      mapListener.current?.remove();
      mapListener.current = null;
      mapRef.current = null;
      geocodeSequence.current++;
    },
    [mode, selectedSceneId]
  );
  const geocode = (map = mapRef.current) => {
    const address = current.current.lossLocation?.trim();
    if (!map || !address || !window.google) {
      toast.error(
        "Map is not ready or the location is empty. Try again when the map loads."
      );
      return;
    }
    const token = ++geocodeSequence.current;
    const sceneToken = generation.current;
    new google.maps.Geocoder().geocode({ address }, (results, status) => {
      if (
        !mounted.current ||
        token !== geocodeSequence.current ||
        sceneToken !== generation.current ||
        current.current.lossLocation?.trim() !== address
      )
        return;
      if (status === "OK" && results?.[0]) {
        map.setCenter(results[0].geometry.location);
        map.setZoom(18);
      } else
        toast.error(
          "Location not found. Refine the loss location and try again."
        );
    });
  };
  const openLocationMap = () => {
    if (!location.trim()) {
      toast.error(
        "Enter a loss location, intersection, or approximate address first."
      );
      return;
    }
    if (mode === "map") geocode();
    else {
      setTool("pan");
      setMode("map");
    }
  };
  const sceneContext = `Accident workspace: ${layout.replace("_", " ")}; ${scene.vehicles.map(vehicle => `${vehicle.label} (${vehicle.kind}) at ${Math.round(vehicle.x)},${Math.round(vehicle.y)}, facing ${Math.round(vehicle.rotation)}°`).join("; ") || "no vehicles placed"}; markers: ${scene.marks.map(mark => mark.kind).join(", ") || "none"}.`;
  const analysisInFlight = useRef(false);
  const submitAnalysis = async () => {
    if (analysisInFlight.current) return;
    if (!narrative.trim() || !state) {
      toast.error("Add a driver narrative and state of loss before analysis.");
      return;
    }
    const token = generation.current;
    const inputSnapshot = JSON.stringify(current.current);
    analysisInFlight.current = true;
    setAnalyzing(true);
    setSceneError("");
    try {
      const result = await analyze.mutateAsync({
        narrative,
        folNarrative: folNarrative || undefined,
        state,
        accidentType: undefined,
        damageLocation: undefined,
        policeReport: undefined,
        additionalContext: `${sceneContext}${location ? ` Loss location: ${location}.` : ""}`,
      });
      if (
        !mounted.current ||
        token !== generation.current ||
        inputSnapshot !== JSON.stringify(current.current)
      )
        return;
      setAnalysisResult(result);
      toast.success("Analysis ready. Save this version to retain it.");
    } catch (cause) {
      if (mounted.current && token === generation.current) {
        const message =
          cause instanceof Error
            ? cause.message
            : "Liability analysis failed. Try again.";
        setSceneError(message);
        toast.error(message);
      }
    } finally {
      analysisInFlight.current = false;
      if (mounted.current) setAnalyzing(false);
    }
  };
  const structured = analysisResult?.structured;
  const copyDetermination = async () => {
    try {
      await copyWorkspaceText(
        structured
          ? [
              structured.faultAnalysis,
              structured.stateLawImpact,
              structured.recommendedAction,
            ]
              .filter(Boolean)
              .join("\n\n")
          : (analysisResult?.determination ?? "")
      );
      toast.success("Liability workpad copied");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Copy failed.");
    }
  };

  return (
    <fieldset disabled={saving || analyzing} className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor="scene-version-picker">Saved workspaces</Label>
          <select
            id="scene-version-picker"
            className="mt-1 w-full rounded-md border border-border bg-card text-card-foreground p-2 text-sm focus-visible:ring-2 focus-visible:ring-ring"
            value={selectedSceneId ?? "new"}
            onChange={event => selectScene(event.target.value)}
          >
            <option value="new">New accident workspace</option>
            {scenes.map(item => (
              <option key={item.id} value={item.id}>
                {item.title} — {item.versionLabel}
              </option>
            ))}
          </select>
        </div>
        <span role="status" className="text-xs text-muted-foreground">
          {saving ? "Saving…" : dirty ? "Unsaved scene changes" : "Scene saved"}
        </span>
      </div>
      {sceneError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive p-3 text-sm text-destructive"
        >
          {sceneError}
        </p>
      )}
      <Card className="border-border shadow-sm">
        <CardContent className="p-4 flex flex-col lg:flex-row gap-3 lg:items-end">
          <div className="flex-1">
            <Label htmlFor="scene-title">Workspace name</Label>
            <Input
              id="scene-title"
              value={title}
              onChange={event => setTitle(event.target.value)}
              className="mt-1"
            />
          </div>
          <div className="w-full lg:w-44">
            <Label>Version</Label>
            <Select value={version} onValueChange={setVersion}>
              <SelectTrigger className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[
                  "Member Version",
                  "Claimant Version",
                  "Witness Version",
                  "My Analysis",
                ].map(value => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="w-full lg:w-28">
            <Label>State</Label>
            <Select value={state} onValueChange={setState}>
              <SelectTrigger className="mt-1">
                <SelectValue placeholder="State" />
              </SelectTrigger>
              <SelectContent>
                {STATE_OPTIONS.map(value => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="w-full lg:flex-1">
            <Label htmlFor="scene-location">Loss location</Label>
            <div className="mt-1 flex gap-2">
              <Input
                id="scene-location"
                value={location}
                onChange={event => setLocation(event.target.value)}
                placeholder="Address, cross streets, or approximate location"
              />
              <Button
                variant="outline"
                className="shrink-0"
                onClick={openLocationMap}
              >
                <MapPin className="mr-1.5 h-4 w-4" />
                Map
              </Button>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={exportSvg}>
              <FileDown className="mr-2 h-4 w-4" />
              Export
            </Button>
            <Button onClick={save} disabled={saving}>
              {saving ? (
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Check className="mr-2 h-4 w-4" />
              )}
              Save version
            </Button>
          </div>
        </CardContent>
      </Card>
      <div className="grid xl:grid-cols-[220px_minmax(0,1fr)_330px] gap-5">
        <Card className="border-border shadow-sm h-fit">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">Scene tools</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label className="text-xs">Road layout</Label>
              <Select
                value={layout}
                onValueChange={value => setLayout(value as RoadLayout)}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROAD_LAYOUTS.map(item => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium">Add road controls</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ["stop", "Stop sign"],
                  ["light", "Traffic light"],
                  ["crosswalk", "Crosswalk"],
                  ["impact", "Impact"],
                  ["arrow", "Arrow"],
                  ["note", "Evidence label"],
                ].map(([kind, label]) => (
                  <Button
                    key={kind}
                    variant="outline"
                    size="sm"
                    className="text-xs justify-start"
                    onClick={() => addMark(kind as SceneMark["kind"])}
                  >
                    {label}
                  </Button>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  className="col-span-2 text-xs justify-start"
                  onClick={addRoadLabel}
                >
                  <Type className="mr-2 h-3.5 w-3.5" />
                  Road name label
                </Button>
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium">Add people & vehicles</p>
              <div className="space-y-1">
                {VEHICLE_KINDS.map(item => (
                  <Button
                    key={item.value}
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start text-xs"
                    onClick={() => addVehicle(item.value)}
                  >
                    <Car
                      className="mr-2 h-3.5 w-3.5"
                      style={{ color: item.color }}
                    />
                    {item.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="border-t pt-3">
              <Button
                size="sm"
                className={`w-full ${tool === "draw" ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}`}
                variant={tool === "draw" ? "default" : "outline"}
                onClick={() => setTool(tool === "draw" ? "select" : "draw")}
              >
                <Pencil className="mr-2 h-3.5 w-3.5" />
                {tool === "draw" ? "Drawing enabled" : "Freehand draw"}
              </Button>
            </div>
          </CardContent>
        </Card>
        <Card className="border-border shadow-sm overflow-hidden">
          <CardHeader className="pb-3 flex-wrap flex-row gap-3 items-center justify-between space-y-0">
            <div>
              <CardTitle className="text-sm">Accident Workspace</CardTitle>
              <CardDescription>
                Drag vehicles, controls, or road labels. Select a vehicle and
                drag its violet handle to rotate. Use Pan map to move the
                basemap; overlays stay at diagram positions.
              </CardDescription>
            </div>
            <Tabs
              value={mode}
              onValueChange={value => {
                activePointer.current = null;
                setTool(value === "map" ? "pan" : "select");
                setMode(value as "diagram" | "map");
              }}
            >
              <TabsList className="h-8">
                <TabsTrigger value="diagram" className="text-xs h-7">
                  <Pencil className="mr-1 h-3 w-3" />
                  Diagram
                </TabsTrigger>
                <TabsTrigger value="map" className="text-xs h-7">
                  <MapIcon className="mr-1 h-3 w-3" />
                  Map
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </CardHeader>
          <CardContent className="p-0">
            <div className="relative aspect-square overflow-hidden bg-muted text-muted-foreground">
              {mode === "diagram" ? (
                <SceneSvg
                  layout={layout}
                  scene={scene}
                  selectedVehicleId={selectedVehicleId}
                  onPointer={handlePointer}
                  onItemPointerDown={beginItemPointer}
                />
              ) : (
                <div className="relative h-full">
                  <MapView
                    key={`map-${selectedSceneId ?? "new"}`}
                    className="h-full"
                    initialCenter={
                      (
                        scene.mapView as
                          | { center?: google.maps.LatLngLiteral }
                          | undefined
                      )?.center ?? { lat: 39.084, lng: -77.152 }
                    }
                    initialZoom={
                      (scene.mapView as { zoom?: number } | undefined)?.zoom ??
                      12
                    }
                    onMapReady={map => {
                      if (
                        !mounted.current ||
                        current.current.id !== (selectedSceneId ?? undefined)
                      )
                        return;
                      mapRef.current = map;
                      mapListener.current?.remove();
                      mapListener.current = map.addListener("idle", () => {
                        const center = map.getCenter()?.toJSON();
                        const zoom = map.getZoom();
                        if (
                          mounted.current &&
                          mapRef.current === map &&
                          current.current.id ===
                            (selectedSceneId ?? undefined) &&
                          center &&
                          zoom !== undefined
                        )
                          setScene(current => ({
                            ...current,
                            mapView: {
                              ...((current.mapView as object) ?? {}),
                              center,
                              zoom,
                            },
                          }));
                      });
                      if (!scene.mapView && location.trim()) geocode(map);
                    }}
                  />
                  <div className="absolute inset-0 pointer-events-none">
                    <SceneSvg
                      layout={layout}
                      showRoad={false}
                      drawing={tool === "draw"}
                      pan={tool === "pan"}
                      scene={scene}
                      selectedVehicleId={selectedVehicleId}
                      onPointer={handlePointer}
                      onItemPointerDown={beginItemPointer}
                    />
                  </div>
                  <div className="absolute top-3 left-3 right-3 flex flex-wrap gap-2">
                    <Input
                      aria-label="Search loss location on map"
                      className="bg-card text-card-foreground shadow-sm flex-1 min-w-0"
                      value={location}
                      onChange={event => setLocation(event.target.value)}
                      placeholder="Loss location or intersection"
                    />
                    <Button
                      onClick={() => geocode()}
                      aria-label="Search map location"
                    >
                      <Search className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      className="bg-card text-card-foreground"
                      onClick={() => {
                        activePointer.current = null;
                        setTool(tool === "pan" ? "select" : "pan");
                      }}
                    >
                      {tool === "pan" ? "Edit scene" : "Pan map"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
            {scene.marks.length > 0 && (
              <div className="border-t p-3 space-y-2">
                <p className="text-xs font-medium">
                  Road controls & evidence labels
                </p>
                {scene.marks.map(mark => (
                  <div
                    key={mark.id}
                    className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2"
                  >
                    <span className="text-xs capitalize">{mark.kind}</span>
                    {mark.kind === "note" && (
                      <Input
                        aria-label="Evidence label text"
                        className="h-8 w-32"
                        value={mark.text ?? ""}
                        onChange={event =>
                          setScene(current => ({
                            ...current,
                            marks: current.marks.map(item =>
                              item.id === mark.id
                                ? { ...item, text: event.target.value }
                                : item
                            ),
                          }))
                        }
                      />
                    )}
                    {["x", "y", "rotation"].map(key => (
                      <label
                        key={key}
                        className="flex items-center gap-1 text-xs"
                      >
                        {key}
                        <input
                          aria-label={`${mark.kind} ${key}`}
                          type="number"
                          min="0"
                          max={key === "rotation" ? 359 : 100}
                          className="w-14 rounded border border-border bg-card text-card-foreground p-1"
                          value={
                            key === "x"
                              ? mark.x
                              : key === "y"
                                ? mark.y
                                : (mark.rotation ?? 0)
                          }
                          onChange={event =>
                            setScene(current => ({
                              ...current,
                              marks: current.marks.map(item =>
                                item.id === mark.id
                                  ? {
                                      ...item,
                                      [key]: Math.max(
                                        0,
                                        Math.min(
                                          key === "rotation" ? 359 : 100,
                                          Number(event.target.value)
                                        )
                                      ),
                                    }
                                  : item
                              ),
                            }))
                          }
                        />
                      </label>
                    ))}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${mark.kind}`}
                      onClick={() =>
                        setScene(current => ({
                          ...current,
                          marks: current.marks.filter(
                            item => item.id !== mark.id
                          ),
                        }))
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {scene.strokes.length > 0 && (
              <div className="border-t p-3 flex flex-wrap gap-2">
                {scene.strokes.map((stroke, index) => (
                  <Button
                    key={stroke.id}
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setScene(current => ({
                        ...current,
                        strokes: current.strokes.filter(
                          item => item.id !== stroke.id
                        ),
                      }))
                    }
                  >
                    Delete drawing {index + 1}
                  </Button>
                ))}
              </div>
            )}
            {(scene.vehicles.length > 0 || scene.roadLabels.length > 0) && (
              <div className="border-t p-3 space-y-2">
                <div className="flex flex-wrap gap-2">
                  {scene.vehicles.map(vehicle => (
                    <div
                      key={vehicle.id}
                      className={`flex flex-wrap items-center gap-1 rounded-lg border bg-card text-card-foreground px-2 py-1 text-xs ${selectedVehicleId === vehicle.id ? "ring-1 ring-ring" : ""}`}
                    >
                      <button
                        aria-label={`Select ${vehicle.label}`}
                        onClick={() => setSelectedVehicleId(vehicle.id)}
                      >
                        <span
                          className="block h-2 w-2 rounded-full"
                          style={{ backgroundColor: vehicle.color }}
                        />
                      </button>
                      <Input
                        aria-label={`${vehicle.label} label`}
                        className="h-6 w-14 px-1 text-xs border-0"
                        value={vehicle.label}
                        onChange={event =>
                          setScene(current => ({
                            ...current,
                            vehicles: current.vehicles.map(item =>
                              item.id === vehicle.id
                                ? { ...item, label: event.target.value }
                                : item
                            ),
                          }))
                        }
                      />
                      <button
                        aria-label="Rotate 15 degrees counterclockwise"
                        title="Rotate 15 degrees counterclockwise"
                        onClick={() =>
                          setScene(current => ({
                            ...current,
                            vehicles: current.vehicles.map(item =>
                              item.id === vehicle.id
                                ? {
                                    ...item,
                                    rotation: (item.rotation + 345) % 360,
                                  }
                                : item
                            ),
                          }))
                        }
                      >
                        <RotateCw className="h-3.5 w-3.5 -scale-x-100" />
                      </button>
                      <input
                        aria-label={`${vehicle.label} rotation`}
                        className="w-14 accent-primary"
                        type="range"
                        min="0"
                        max="359"
                        value={vehicle.rotation}
                        onChange={event =>
                          setScene(current => ({
                            ...current,
                            vehicles: current.vehicles.map(item =>
                              item.id === vehicle.id
                                ? {
                                    ...item,
                                    rotation: Number(event.target.value),
                                  }
                                : item
                            ),
                          }))
                        }
                      />
                      <button
                        aria-label="Rotate 15 degrees clockwise"
                        title="Rotate 15 degrees clockwise"
                        onClick={() =>
                          setScene(current => ({
                            ...current,
                            vehicles: current.vehicles.map(item =>
                              item.id === vehicle.id
                                ? {
                                    ...item,
                                    rotation: (item.rotation + 15) % 360,
                                  }
                                : item
                            ),
                          }))
                        }
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        aria-label={`Delete ${vehicle.label}`}
                        onClick={() => {
                          setSelectedVehicleId(null);
                          setScene(current => ({
                            ...current,
                            vehicles: current.vehicles.filter(
                              item => item.id !== vehicle.id
                            ),
                          }));
                        }}
                      >
                        <X className="h-3.5 w-3.5 text-muted-foreground" />
                      </button>
                    </div>
                  ))}
                </div>
                {scene.roadLabels.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {scene.roadLabels.map(label => (
                      <div
                        key={label.id}
                        className="flex flex-wrap items-center gap-1 rounded-lg border bg-muted text-muted-foreground px-2 py-1 text-xs"
                      >
                        <MapPin className="h-3.5 w-3.5 text-primary" />
                        <Input
                          aria-label="Road label"
                          className="h-6 w-28 border-0 bg-transparent px-1 text-xs"
                          value={label.text}
                          onChange={event =>
                            setScene(current => ({
                              ...current,
                              roadLabels: current.roadLabels.map(item =>
                                item.id === label.id
                                  ? { ...item, text: event.target.value }
                                  : item
                              ),
                            }))
                          }
                        />
                        {["x", "y", "rotation"].map(key => (
                          <input
                            key={key}
                            aria-label={`Road label ${label.text} ${key}`}
                            type="number"
                            min="0"
                            max={key === "rotation" ? 359 : 100}
                            className="h-7 w-12 rounded border border-border bg-card text-card-foreground"
                            value={
                              key === "x"
                                ? label.x
                                : key === "y"
                                  ? label.y
                                  : (label.rotation ?? 0)
                            }
                            onChange={event =>
                              setScene(current => ({
                                ...current,
                                roadLabels: current.roadLabels.map(item =>
                                  item.id === label.id
                                    ? {
                                        ...item,
                                        [key]: Math.max(
                                          0,
                                          Math.min(
                                            key === "rotation" ? 359 : 100,
                                            Number(event.target.value)
                                          )
                                        ),
                                      }
                                    : item
                                ),
                              }))
                            }
                          />
                        ))}
                        <button
                          aria-label={`Delete road label ${label.text}`}
                          onClick={() =>
                            setScene(current => ({
                              ...current,
                              roadLabels: current.roadLabels.filter(
                                item => item.id !== label.id
                              ),
                            }))
                          }
                        >
                          <X className="h-3.5 w-3.5 text-muted-foreground" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card className="border-border shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Liability workpad</CardTitle>
              <CardDescription>
                Use the scene as evidence—not as a final accident
                reconstruction.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label htmlFor="scene-facts" className="text-xs">
                  First notice / facts of loss
                </Label>
                <Textarea
                  className="mt-1 min-h-20 text-xs"
                  id="scene-facts"
                  value={folNarrative}
                  onChange={event => setFolNarrative(event.target.value)}
                  placeholder="Key loss facts, statements, damage, report details..."
                />
              </div>
              <div>
                <Label htmlFor="scene-narrative" className="text-xs">
                  Driver narrative <span className="text-rose-600">*</span>
                </Label>
                <Textarea
                  className="mt-1 min-h-24 text-xs"
                  id="scene-narrative"
                  value={narrative}
                  onChange={event => setNarrative(event.target.value)}
                  placeholder="What happened, in the driver’s own words?"
                />
              </div>
              <Button
                className="w-full"
                onClick={submitAnalysis}
                disabled={analyzing}
              >
                {analyzing ? (
                  <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Target className="mr-2 h-4 w-4" />
                )}
                Analyze liability
              </Button>
              <Button
                variant="outline"
                className="w-full"
                disabled={saving || analyzing}
                onClick={async () => {
                  if (await save()) navigate("/kb/liability-guide");
                }}
              >
                Open full Liability Guide{" "}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
            </CardContent>
          </Card>
          {structured && (
            <Card className="border-border bg-accent text-accent-foreground shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center justify-between">
                  Liability & recoverability{" "}
                  <Badge className="bg-primary text-primary-foreground">
                    AI-assisted
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg bg-card text-card-foreground p-2 border">
                    <p className="text-[10px] uppercase text-muted-foreground">
                      Estimated fault
                    </p>
                    <p className="font-semibold">
                      {structured.estimatedFaultPct ?? "Review facts"}
                    </p>
                  </div>
                  <div className="rounded-lg bg-card text-card-foreground p-2 border">
                    <p className="text-[10px] uppercase text-muted-foreground">
                      Recovery likelihood
                    </p>
                    <p className="font-semibold">
                      {structured.recoveryLikelihood ?? "Review facts"}
                    </p>
                  </div>
                </div>
                <p className="leading-5">{structured.faultAnalysis}</p>
                {Array.isArray(structured.evidenceNeeded) && (
                  <div>
                    <p className="text-xs font-semibold mb-1">
                      Evidence to obtain
                    </p>
                    <ul className="space-y-1 text-xs">
                      {structured.evidenceNeeded.map((item: string) => (
                        <li key={item} className="flex gap-1.5">
                          <span className="text-primary">•</span>
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={copyDetermination}
                >
                  <Copy className="mr-2 h-3.5 w-3.5" />
                  Copy determination
                </Button>
              </CardContent>
            </Card>
          )}
          {analysisResult?.determination && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">
                  AI-assisted determination
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap break-words text-sm">
                  {analysisResult.determination}
                </p>
                <Button
                  variant="outline"
                  className="mt-3"
                  onClick={copyDetermination}
                >
                  Copy determination
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </fieldset>
  );
}

export default function ClaimsWorkspace() {
  const { user } = useAuth();
  const { isImpersonating } = useImpersonation();
  const previewHeader = (
    window as typeof window & { __whipActiveImpersonation?: string }
  ).__whipActiveImpersonation;
  const unavailable = isImpersonating || Boolean(previewHeader) || !user;
  return (
    <WhipLayout>
      {unavailable ? (
        <ResourcePageFrame
          title="Claims Workspace"
          description="Personal notes, follow-ups, and accident scenes."
          icon={NotebookPen}
        >
          <Card>
            <CardContent className="p-5">
              <p role="status">
                {user
                  ? "Personal Claims Workspace is unavailable in Handler View. Exit preview to use your own workspace. No personal data is loaded or changed in preview."
                  : "Sign in to use your personal Claims Workspace."}
              </p>
            </CardContent>
          </Card>
        </ResourcePageFrame>
      ) : (
        <ClaimsWorkspaceBody key={user.id} />
      )}
    </WhipLayout>
  );
}

function ClaimsWorkspaceBody() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const {
    data,
    isLoading,
    error: dashboardError,
    refetch,
  } = trpc.claimsWorkspace.dashboard.useQuery(undefined, {
    refetchOnWindowFocus: false,
  });
  const [tab, setTab] = useState("notes");
  const [noteSearch, setNoteSearch] = useState("");
  const [quickText, setQuickText] = useState("");
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDue, setTaskDue] = useState("");
  const [taskDetails, setTaskDetails] = useState("");
  const [taskReminder, setTaskReminder] = useState("");
  const [taskRepeat, setTaskRepeat] = useState<
    "none" | "daily" | "weekdays" | "weekly" | "monthly"
  >("none");
  const [taskPriority, setTaskPriority] = useState<
    "normal" | "high" | "urgent"
  >("normal");
  const mutationError = (cause: { message: string }) =>
    toast.error(cause.message || "Change could not be saved. Try again.");
  const saveNote = trpc.claimsWorkspace.saveNote.useMutation();
  const notebook = useWorkspaceNote(
    draft =>
      saveNote.mutateAsync({
        id: draft.id ?? undefined,
        title: draft.title.trim() || "Untitled note",
        content: draft.content,
        tags: draft.tags,
      }),
    () => {
      void utils.claimsWorkspace.dashboard.invalidate();
    }
  );
  const {
    id: noteId,
    title: noteTitle,
    content: noteContent,
    tags: noteTags,
  } = notebook.draft;
  const setNoteTitle = (title: string) => notebook.edit({ title });
  const setNoteContent = (content: string) => notebook.edit({ content });
  const setNoteTags = (tags: string[] | ((current: string[]) => string[])) =>
    notebook.edit(draft => ({
      tags: typeof tags === "function" ? tags(draft.tags) : tags,
    }));
  const [switchingNote, setSwitchingNote] = useState(false);
  const togglePin = trpc.claimsWorkspace.setNotePinned.useMutation({
    onError: mutationError,
    onSuccess: () => utils.claimsWorkspace.dashboard.invalidate(),
  });
  const archiveNote = trpc.claimsWorkspace.archiveNote.useMutation({
    onError: mutationError,
  });
  const archiveCurrentNote = async () => {
    const id = notebook.draft.id;
    if (!id || switchingNote) return;
    setSwitchingNote(true);
    try {
      if (await notebook.flush()) {
        await archiveNote.mutateAsync({ id });
        notebook.reset();
        await utils.claimsWorkspace.dashboard.invalidate();
      }
    } catch (cause) {
      /* mutation reports the error; retain the current note */
    } finally {
      setSwitchingNote(false);
    }
  };
  const saveQuickNote = trpc.claimsWorkspace.saveQuickNote.useMutation({
    onError: mutationError,
    onSuccess: (_result, input) => {
      setQuickText(current => (current === input.content ? "" : current));
      utils.claimsWorkspace.dashboard.invalidate();
    },
  });
  const archiveQuickNote = trpc.claimsWorkspace.archiveQuickNote.useMutation({
    onError: mutationError,
    onSuccess: () => utils.claimsWorkspace.dashboard.invalidate(),
  });
  const convertQuickNote =
    trpc.claimsWorkspace.convertQuickNoteToTask.useMutation({
      onError: mutationError,
      onSuccess: () => {
        utils.claimsWorkspace.dashboard.invalidate();
        toast.success("Quick note converted to a task");
      },
    });
  const saveTask = trpc.claimsWorkspace.saveTask.useMutation({
    onError: mutationError,
    onSuccess: () => {
      utils.claimsWorkspace.dashboard.invalidate();
      setTaskDialogOpen(false);
      setTaskTitle("");
      setTaskDue("");
      setTaskDetails("");
      setTaskReminder("");
      setTaskRepeat("none");
      setTaskPriority("normal");
      toast.success("Task saved");
    },
  });
  const setTaskStatus = trpc.claimsWorkspace.setTaskStatus.useMutation({
    onError: mutationError,
    onSuccess: () => utils.claimsWorkspace.dashboard.invalidate(),
  });
  const snoozeTask = trpc.claimsWorkspace.snoozeTask.useMutation({
    onError: mutationError,
    onSuccess: () => {
      utils.claimsWorkspace.dashboard.invalidate();
      toast.success(
        "Reminder snoozed until tomorrow at 9 AM; due date is unchanged"
      );
    },
  });

  const openNote = async (note: any) => {
    if (switchingNote) return;
    setSwitchingNote(true);
    try {
      if (
        await notebook.open({
          id: note.id,
          title: note.title,
          content: note.content,
          tags: Array.isArray(note.tags) ? note.tags : [],
        })
      )
        setTab("notes");
    } finally {
      setSwitchingNote(false);
    }
  };
  const createNote = async () => {
    if (switchingNote) return;
    setSwitchingNote(true);
    try {
      if (!(await notebook.flush())) return;
      if (noteId !== null && !(await notebook.open(emptyNote()))) return;
      if (
        notebook.draft.id === null &&
        noteId === null &&
        notebook.status === "idle"
      )
        notebook.edit({ title: "Untitled note" });
      // Preserve an unsaved initial draft rather than replacing it with placeholder text.
      if (noteId !== null) notebook.edit({ title: "Untitled note" });
      if (await notebook.flush()) setTab("notes");
    } finally {
      setSwitchingNote(false);
    }
  };
  const changeTab = async (value: string) => {
    if (switchingNote) return;
    setSwitchingNote(true);
    try {
      if (await notebook.flush()) setTab(value);
    } finally {
      setSwitchingNote(false);
    }
  };
  const saveTaskFromDialog = () => {
    if (!taskTitle.trim()) return;
    if (
      [taskDue, taskReminder].some(
        value => value && !Number.isFinite(new Date(value).getTime())
      )
    ) {
      toast.error("Enter valid due and reminder dates.");
      return;
    }
    saveTask.mutate({
      title: taskTitle,
      details: taskDetails || null,
      priority: taskPriority,
      dueAt: taskDue ? new Date(taskDue) : null,
      remindAt: taskReminder ? new Date(taskReminder) : null,
      repeatRule: taskRepeat,
      sourceNoteId: noteId ?? null,
    });
  };
  const tasks = data?.tasks ?? [];
  const completedTasks = data?.completedTasks ?? [];
  const [taskNow, setTaskNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setTaskNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const {
    today: dueToday,
    overdue,
    week: dueWeek,
    upcoming,
  } = taskBuckets(tasks, taskNow);
  const visibleNotes = (data?.notes ?? []).filter(note =>
    `${note.title} ${note.content} ${Array.isArray(note.tags) ? (note.tags as string[]).join(" ") : ""}`
      .toLowerCase()
      .includes(noteSearch.toLowerCase())
  );

  return (
    <ResourcePageFrame
      title="Claims Workspace"
      description="Think, visualize, remember, then document the final decision in Snapsheet."
      icon={NotebookPen}
      actions={
        <>
          <Button variant="outline" onClick={() => setTaskDialogOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            New task
          </Button>
          <Button
            onClick={createNote}
            disabled={saveNote.isPending || switchingNote}
          >
            <NotebookPen className="mr-2 h-4 w-4" />
            New note
          </Button>
        </>
      }
      className="[&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-ring [&_button]:focus-visible:outline-none"
    >
      {isLoading && (
        <p
          role="status"
          className="rounded-xl border border-border bg-card p-4 text-card-foreground"
        >
          Loading your workspace…
        </p>
      )}
      {dashboardError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive bg-card p-4 text-card-foreground"
        >
          <p>Workspace could not be loaded. {dashboardError.message}</p>
          <Button
            className="mt-2"
            variant="outline"
            onClick={() => void refetch()}
          >
            Retry loading
          </Button>
        </div>
      )}
      <Tabs value={tab} onValueChange={changeTab} className="space-y-5">
        <TabsList className="h-auto w-full sm:w-auto flex flex-wrap justify-start rounded-xl bg-card text-card-foreground border border-border p-1 shadow-sm">
          <TabsTrigger
            value="notes"
            className="rounded-lg gap-1.5 text-xs sm:text-sm"
          >
            <BookOpen className="h-4 w-4" />
            Notes
          </TabsTrigger>
          <TabsTrigger
            value="accident"
            className="rounded-lg gap-1.5 text-xs sm:text-sm"
          >
            <Car className="h-4 w-4" />
            Accident Workspace
          </TabsTrigger>
          <TabsTrigger
            value="tasks"
            className="rounded-lg gap-1.5 text-xs sm:text-sm"
          >
            <ListChecks className="h-4 w-4" />
            Tasks & Alerts
          </TabsTrigger>
        </TabsList>
        <TabsContent value="notes" className="m-0">
          <div className="grid xl:grid-cols-[255px_minmax(0,1fr)_280px] gap-5">
            <Card className="h-fit border-border shadow-sm">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm">My notes</CardTitle>
                  <Button
                    aria-label="Create note"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={switchingNote}
                    onClick={createNote}
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <div className="relative">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    aria-label="Search notes"
                    className="h-8 pl-8 text-xs"
                    value={noteSearch}
                    onChange={event => setNoteSearch(event.target.value)}
                    placeholder="Search notes"
                  />
                </div>
              </CardHeader>
              <CardContent className="space-y-1 max-h-[620px] overflow-y-auto">
                {visibleNotes.length === 0 ? (
                  <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                    Create a notebook page to begin.
                  </p>
                ) : (
                  visibleNotes.map(note => (
                    <button
                      key={note.id}
                      disabled={switchingNote}
                      onClick={() => openNote(note)}
                      className={`w-full rounded-lg p-2.5 text-left transition-colors ${note.id === noteId ? "bg-accent text-accent-foreground ring-1 ring-ring" : "hover:bg-muted text-muted-foreground"}`}
                    >
                      <div className="flex items-start gap-1">
                        <p className="flex-1 truncate text-sm font-medium">
                          {note.title}
                        </p>
                        {note.isPinned ? (
                          <Pin className="h-3.5 w-3.5 fill-violet-600 text-violet-600" />
                        ) : null}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                        {notePlainText(note.content)}
                      </p>
                      <div className="mt-2 flex gap-1">
                        {(Array.isArray(note.tags)
                          ? (note.tags as string[])
                          : []
                        )
                          .slice(0, 2)
                          .map(tag => (
                            <Badge
                              key={tag}
                              variant="outline"
                              className="h-4 px-1 text-[9px]"
                            >
                              {tag}
                            </Badge>
                          ))}
                      </div>
                    </button>
                  ))
                )}
              </CardContent>
            </Card>
            <div className="space-y-3">
              <Card className="border-border shadow-sm">
                <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Input
                    aria-label="Note title"
                    maxLength={256}
                    disabled={switchingNote}
                    className="text-lg font-semibold"
                    value={noteTitle}
                    onChange={event => setNoteTitle(event.target.value)}
                    placeholder="Note title"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!noteId || switchingNote || togglePin.isPending}
                      onClick={() => {
                        const activeNote = (data?.notes ?? []).find(
                          note => note.id === noteId
                        );
                        if (noteId)
                          togglePin.mutate({
                            id: noteId,
                            isPinned: !activeNote?.isPinned,
                          });
                      }}
                    >
                      <Pin className="mr-1.5 h-3.5 w-3.5" />
                      Pin
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={
                        !noteId || switchingNote || archiveNote.isPending
                      }
                      onClick={archiveCurrentNote}
                    >
                      <Archive className="mr-1.5 h-3.5 w-3.5" />
                      Archive
                    </Button>
                  </div>
                </CardContent>
              </Card>
              <fieldset disabled={switchingNote} className="min-w-0">
                <RichEditor
                  key={noteId ?? "new"}
                  value={noteContent}
                  disabled={switchingNote}
                  onChange={setNoteContent}
                />
              </fieldset>
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card text-card-foreground p-3 shadow-sm">
                <Badge variant="outline" className="h-6">
                  Autosaves edited notes
                </Badge>
                {noteTags.map(tag => (
                  <Badge
                    key={tag}
                    className="h-6 bg-accent text-accent-foreground hover:bg-accent"
                  >
                    {tag}
                    <button
                      aria-label={`Remove tag ${tag}`}
                      disabled={switchingNote}
                      onClick={() =>
                        setNoteTags(tags => tags.filter(value => value !== tag))
                      }
                      className="ml-1"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
                <Input
                  aria-label="Add note tag"
                  disabled={switchingNote}
                  className="h-7 w-32 text-xs"
                  placeholder="Add tag + Enter"
                  onKeyDown={event => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      const tag = event.currentTarget.value.trim();
                      if (tag.length > 32 || noteTags.length >= 12) {
                        toast.error(
                          "Use up to 12 tags, each 32 characters or fewer."
                        );
                        return;
                      }
                      if (tag && !noteTags.includes(tag))
                        setNoteTags(tags => [...tags, tag]);
                      event.currentTarget.value = "";
                    }
                  }}
                />
                <span
                  role="status"
                  className="ml-auto text-xs text-muted-foreground"
                >
                  {notebook.status === "saving"
                    ? "Saving…"
                    : notebook.status === "dirty"
                      ? "Unsaved changes"
                      : notebook.status === "error"
                        ? "Save failed — edits retained"
                        : noteId
                          ? "Saved"
                          : "Draft — choose New note to save"}
                </span>
                {(notebook.status === "dirty" ||
                  notebook.status === "error") && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={switchingNote}
                    onClick={() => void notebook.flush()}
                  >
                    Save now
                  </Button>
                )}
                {notebook.error && (
                  <p role="alert" className="w-full text-sm text-destructive">
                    {notebook.error}
                  </p>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const selection = window.getSelection()?.toString().trim();
                    setTaskTitle(selection || noteTitle);
                    setTaskDialogOpen(true);
                  }}
                >
                  <ListChecks className="mr-2 h-3.5 w-3.5" />
                  Create task
                </Button>
              </div>
            </div>
            <div className="space-y-4">
              <Card className="border-border shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm">Quick Notes</CardTitle>
                  <CardDescription>
                    Short-lived reminders and scratch thoughts.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Textarea
                    aria-label="Quick note"
                    className="min-h-20 text-sm"
                    value={quickText}
                    onChange={event => setQuickText(event.target.value)}
                    placeholder="Waiting on police report…"
                  />
                  <Button
                    size="sm"
                    className="w-full"
                    disabled={!quickText.trim() || saveQuickNote.isPending}
                    onClick={() => saveQuickNote.mutate({ content: quickText })}
                  >
                    <StickyNote className="mr-2 h-3.5 w-3.5" />
                    Save quick note
                  </Button>
                  {(data?.quickNotes ?? []).map(note => (
                    <div
                      key={note.id}
                      className="rounded-lg border border-border bg-muted text-muted-foreground p-3"
                    >
                      <p className="text-xs leading-5">{note.content}</p>
                      <div className="mt-2 flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 text-[10px]"
                          onClick={() =>
                            convertQuickNote.mutate({
                              id: note.id,
                              priority: "normal",
                            })
                          }
                        >
                          To task
                        </Button>
                        <Button
                          aria-label={`Archive quick note ${note.content}`}
                          variant="ghost"
                          size="icon"
                          className="ml-auto h-6 w-6"
                          onClick={() =>
                            archiveQuickNote.mutate({ id: note.id })
                          }
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
              <Card className="border-border shadow-sm">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Today’s focus</CardTitle>
                </CardHeader>
                <CardContent>
                  {dueToday.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No tasks due today.
                    </p>
                  ) : (
                    dueToday.map(task => (
                      <div
                        key={task.id}
                        className="py-2 border-b last:border-0 text-xs flex items-center gap-2"
                      >
                        <CircleDot className="h-3.5 w-3.5 text-violet-700" />
                        {task.title}
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>
        <TabsContent
          value="accident"
          forceMount
          hidden={tab !== "accident"}
          className="m-0"
        >
          {!isLoading && !dashboardError && (
            <AccidentWorkspace scenes={data?.scenes ?? []} />
          )}
        </TabsContent>
        <TabsContent value="tasks" className="m-0 space-y-5">
          <div className="flex flex-wrap gap-3 items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold">Tasks & Alerts</h2>
              <p className="text-sm text-muted-foreground">
                Personal follow-up work, independent of the official claims
                system.
              </p>
            </div>
            <Button onClick={() => setTaskDialogOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              New task
            </Button>
          </div>
          <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-4">
            <TaskBucket
              title="Overdue"
              tasks={overdue}
              onComplete={id =>
                setTaskStatus.mutate({ id, status: "completed" })
              }
              onSnooze={id =>
                snoozeTask.mutate({ id, remindAt: tomorrowMorning() })
              }
            />
            <TaskBucket
              title="Due today"
              tasks={dueToday}
              onComplete={id =>
                setTaskStatus.mutate({ id, status: "completed" })
              }
              onSnooze={id =>
                snoozeTask.mutate({ id, remindAt: tomorrowMorning() })
              }
            />
            <TaskBucket
              title="This week"
              tasks={dueWeek}
              onComplete={id =>
                setTaskStatus.mutate({ id, status: "completed" })
              }
              onSnooze={id =>
                snoozeTask.mutate({ id, remindAt: tomorrowMorning() })
              }
            />
            <TaskBucket
              title="Upcoming"
              tasks={upcoming}
              onComplete={id =>
                setTaskStatus.mutate({ id, status: "completed" })
              }
              onSnooze={id =>
                snoozeTask.mutate({ id, remindAt: tomorrowMorning() })
              }
            />
          </div>
          <Card className="border-border shadow-sm">
            <CardHeader>
              <CardTitle className="text-sm">All active tasks</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {tasks.length === 0 ? (
                <p className="py-5 text-sm text-muted-foreground">
                  Create tasks from a note, quick note, accident-workspace
                  label, or here.
                </p>
              ) : (
                tasks.map(task => (
                  <div
                    key={task.id}
                    className="flex flex-wrap items-center gap-3 py-3"
                  >
                    <button
                      aria-label={`Complete ${task.title}`}
                      onClick={() =>
                        setTaskStatus.mutate({
                          id: task.id,
                          status: "completed",
                        })
                      }
                      className="h-5 w-5 rounded border border-border hover:border-[#ff6221]"
                    />
                    <div className="flex-1">
                      <p className="text-sm font-medium">{task.title}</p>
                      {task.details && (
                        <p className="text-xs text-muted-foreground">
                          {task.details}
                        </p>
                      )}
                      {task.repeatRule !== "none" && (
                        <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-primary">
                          Repeats {task.repeatRule}
                        </p>
                      )}
                    </div>
                    <Badge
                      variant="outline"
                      className={priorityClass(task.priority)}
                    >
                      {task.priority}
                    </Badge>
                    <span className="text-xs text-muted-foreground min-w-24 text-right">
                      {task.dueAt
                        ? format(new Date(task.dueAt), "MMM d, h:mm a")
                        : "No due date"}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
          <Card className="border-border shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Completed history</CardTitle>
              <CardDescription>
                Recently completed personal follow-up tasks.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {completedTasks.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No completed tasks yet.
                </p>
              ) : (
                <div className="divide-y">
                  {completedTasks.map(task => (
                    <div
                      key={task.id}
                      className="flex items-center gap-3 py-2.5"
                    >
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <div className="flex-1">
                        <p className="text-sm font-medium line-through text-muted-foreground">
                          {task.title}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Completed{" "}
                          {task.completedAt
                            ? format(
                                new Date(task.completedAt),
                                "MMM d, h:mm a"
                              )
                            : "recently"}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setTaskStatus.mutate({
                            id: task.id,
                            status: "active",
                          })
                        }
                      >
                        Reopen
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <Dialog open={taskDialogOpen} onOpenChange={setTaskDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create task</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label>Task</Label>
              <Input
                className="mt-1"
                value={taskTitle}
                onChange={event => setTaskTitle(event.target.value)}
                aria-label="Task title"
                placeholder="Follow up with claimant…"
              />
            </div>
            <div>
              <Label>
                Details{" "}
                <span className="text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                className="mt-1 min-h-16"
                value={taskDetails}
                onChange={event => setTaskDetails(event.target.value)}
                aria-label="Task details"
                placeholder="Context, contact, claim number, or next step…"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Due date & time</Label>
                <Input
                  className="mt-1"
                  aria-label="Task due date and time"
                  type="datetime-local"
                  value={taskDue}
                  onChange={event => setTaskDue(event.target.value)}
                />
              </div>
              <div>
                <Label>Reminder</Label>
                <Input
                  className="mt-1"
                  aria-label="Task reminder date and time"
                  type="datetime-local"
                  value={taskReminder}
                  onChange={event => setTaskReminder(event.target.value)}
                />
              </div>
              <div>
                <Label>Priority</Label>
                <Select
                  value={taskPriority}
                  onValueChange={value =>
                    setTaskPriority(value as typeof taskPriority)
                  }
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Repeat</Label>
                <Select
                  value={taskRepeat}
                  onValueChange={value =>
                    setTaskRepeat(value as typeof taskRepeat)
                  }
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Does not repeat</SelectItem>
                    <SelectItem value="daily">Daily</SelectItem>
                    <SelectItem value="weekdays">Weekdays</SelectItem>
                    <SelectItem value="weekly">Weekly</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTaskDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={saveTaskFromDialog}
              disabled={!taskTitle.trim() || saveTask.isPending}
            >
              {saveTask.isPending ? "Saving…" : "Save task"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ResourcePageFrame>
  );
}
