/**
 * @jest-environment node
 */
// HR-PROGRESS-INTEGRITY — /training-legacy unlocking and completion come from
// PASSED graded quiz rows; learner-written completed_modules counts only for
// modules that have no quiz.
import { completedModulesFromEvidence } from '@/lib/training/evidence'

const pass = (m: number, extra = {}) => ({ volume: 1, module_num: m, passed: true, certification_id: null, quiz_id: null, ...extra })
const hasQuiz = (m: number) => m !== 11 && m !== 12 // V1 M11/M12 have no quiz

describe('completedModulesFromEvidence', () => {
  it('🛑 a forged completed_modules list [1..9] completes nothing that has a quiz', () => {
    expect(completedModulesFromEvidence(1, [], [1, 2, 3, 4, 5, 6, 7, 8, 9], hasQuiz)).toEqual([])
  })
  it('✅ graded passes complete their modules (and so unlock the next)', () => {
    expect(completedModulesFromEvidence(1, [pass(1), pass(2)], [], hasQuiz)).toEqual([1, 2])
  })
  it('no-quiz modules keep the reported completion (nothing to grade)', () => {
    expect(completedModulesFromEvidence(1, [pass(1)], [1, 11, 12], hasQuiz)).toEqual([1, 11, 12])
  })
  it('🛑 failed, other-volume and assessment rows never count', () => {
    expect(completedModulesFromEvidence(1, [pass(3, { passed: false }), pass(4, { volume: 2 }), pass(5, { quiz_id: 'hartfelt-ready.comprehensive-final' })], [], hasQuiz)).toEqual([])
  })
})
