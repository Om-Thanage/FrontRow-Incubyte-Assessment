import { useEffect, useRef, useState } from "react";
import {
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  Minus,
  Plus,
  Eye,
  UserRound,
} from "lucide-react";
import { position } from "./layout";
import { seatLabel, type Show } from "./model";
import type { createVenue } from "./venue";

export function Sightline({ show, seat }: { show: Show; seat: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const engine = useRef<ReturnType<typeof createVenue> | null>(null);
  const [full, setFull] = useState(false);
  const [behind, setBehind] = useState(false);
  const [paused, setPaused] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const sport = show.category === "Sports";
  const { x, z, floor } = position(seat, sport);
  const distance = Math.hypot(z, x, floor + 1.26 - (sport ? 0 : 2.48));
  const angle = Math.round((Math.abs(Math.atan2(x, z)) * 180) / Math.PI);
  const { seats, art, category } = show;
  useEffect(() => {
    let active = true;
    import("./venue")
      .then(({ createVenue }) => {
        if (!active) return;
        engine.current = createVenue(canvas.current!, show);
        setState("ready");
      })
      .catch(() => {
        if (active) setState("failed");
      });
    return () => {
      active = false;
      engine.current?.destroy();
      engine.current = null;
    };
  }, [seats, art, category]);
  useEffect(() => {
    engine.current?.move(seat, behind);
  }, [seat, behind, state, seats, art, category]);
  useEffect(() => {
    engine.current?.pause(paused);
  }, [paused, state]);
  useEffect(() => {
    function sync() {
      if (!document.fullscreenElement) setFull(false);
    }
    function escape(e: KeyboardEvent) {
      if (full && e.key === "Escape") {
        e.preventDefault();
        setFull(false);
        if (document.fullscreenElement) void document.exitFullscreen();
      }
    }
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("keydown", escape, true);
    };
  }, [full]);
  async function expand() {
    setFull(!full);
    if (full) {
      if (document.fullscreenElement) await document.exitFullscreen();
    } else {
      try {
        await shell.current?.requestFullscreen();
      } catch {
        /* CSS fills the viewport when native fullscreen is unavailable. */
      }
    }
  }
  const drag = useRef<[number, number] | null>(null);
  return (
    <div data-testid="sightline">
      <div className="flex items-center justify-between mb-3">
        <b className="flex gap-2 items-center">
          <Eye size={18} />
          View from {seatLabel(seat)}
        </b>
        <small>3D simulation</small>
      </div>
      <div ref={shell} className={"viewport " + (full ? "expanded" : "")}>
        <canvas
          ref={canvas}
          tabIndex={0}
          aria-label={"3D venue from " + seatLabel(seat)}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = [e.clientX, e.clientY];
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            engine.current?.pan(
              e.clientX - drag.current[0],
              e.clientY - drag.current[1],
            );
            drag.current = [e.clientX, e.clientY];
          }}
          onLostPointerCapture={() => (drag.current = null)}
          onKeyDown={(e) => {
            if (e.key.startsWith("Arrow")) {
              e.preventDefault();
              engine.current?.pan(
                e.key === "ArrowLeft" ? 25 : e.key === "ArrowRight" ? -25 : 0,
                e.key === "ArrowUp" ? 25 : e.key === "ArrowDown" ? -25 : 0,
              );
            }
          }}
        />
        {state !== "ready" && (
          <div className="loadingScene">
            {state === "loading"
              ? "Setting up the stage…"
              : "3D preview unavailable. Enable WebGL 2 or try another browser."}
          </div>
        )}
        {full && (
          <div className="viewCaption">
            <b>
              {show.name} · {seatLabel(seat)}
            </b>
            <p>
              {distance.toFixed(1)} m · {angle}° {x < 0 ? "left" : "right"} ·
              Drag to look around
            </p>
          </div>
        )}
        <button
          className="round expand"
          aria-label={full ? "Exit fullscreen" : "Open fullscreen"}
          onClick={expand}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
        <div className="viewControls">
          <button className="chip" onClick={() => setBehind(!behind)}>
            {behind ? <Eye /> : <UserRound />}
            {behind ? "Seat view" : "See yourself"}
          </button>
          {full && (
            <>
              <button
                className="round"
                aria-label="Zoom out"
                onClick={() => engine.current?.zoom(-0.2)}
              >
                <Minus />
              </button>
              <button
                className="round"
                aria-label="Zoom in"
                onClick={() => engine.current?.zoom(0.2)}
              >
                <Plus />
              </button>
            </>
          )}
          <button
            className="round"
            aria-label="Reset view"
            onClick={() => engine.current?.move(seat, behind)}
          >
            <RotateCcw />
          </button>
          <button
            className="round"
            aria-label={paused ? "Play" : "Pause"}
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        </div>
      </div>
      <div className="angles">
        <span>
          <b>{distance.toFixed(1)} m</b> to {sport ? "pitch" : "stage"}
        </span>
        <span>
          <b>{angle}°</b> {x < 0 ? "left" : "right"} of centre
        </span>
      </div>
      <small>Drag to look around · Estimated venue layout</small>
    </div>
  );
}
