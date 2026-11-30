/**
 * @jest-environment node
 */
// HR-PROGRESS-INTEGRITY — the Training hub marks a HartFelt Ready module
// "completed" only for a PASSED graded module quiz, never because the learner's
// player reported every video watched (training_video_progress is client-written).
import { applyGradedCompletion, deriveModuleProgress } from "@/src/portal/training/helpers";

const mod = (id: string, volume: number, module_num: number) =>
  ({ id, volume, module_num, title_en: id, sort_order: 0 }) as any;
const pass = (volume: number, module_num: number, extra = {}) =>
  ({ volume, module_num, passed: true, certification_id: null, quiz_id: null, ...extra });

const modules = [mod("m11", 1, 1), mod("m12", 1, 2), mod("v4", 4, 1), mod("ctm", 10, 1)];
const videos = [
  { id: "a", module_id: "m11" }, { id: "b", module_id: "m12" }, { id: "c", module_id: "v4" },
] as any;
const allWatched = [{ video_id: "a", completed: true }, { video_id: "b", completed: true }, { video_id: "c", completed: true }] as any;

describe("applyGradedCompletion", () => {
  it("🛑 every video watched but no graded pass → NOT completed (pct still shows watching)", () => {
    const p = applyGradedCompletion(deriveModuleProgress(videos, allWatched), modules, []);
    expect(p.get("m11")).toMatchObject({ completed: false, progress_pct: 100 });
    expect(p.get("m12")!.completed).toBe(false);
  });
  it("✅ a graded pass → completed, even with no videos watched", () => {
    const p = applyGradedCompletion(deriveModuleProgress(videos, []), modules, [pass(1, 2)]);
    expect(p.get("m12")!.completed).toBe(true);
    expect(p.get("m11")!.completed).toBe(false);
  });
  it("🛑 failed attempts and assessment rows never complete a module", () => {
    const p = applyGradedCompletion(deriveModuleProgress(videos, []), modules, [pass(1, 1, { passed: false }), pass(1, 1, { quiz_id: "hartfelt-ready.comprehensive-final" })]);
    expect(p.get("m11")!.completed).toBe(false);
  });
  it("other programs (V4) keep their existing progress semantics", () => {
    const p = applyGradedCompletion(deriveModuleProgress(videos, allWatched), modules, []);
    expect(p.get("v4")!.completed).toBe(true);
  });
});
