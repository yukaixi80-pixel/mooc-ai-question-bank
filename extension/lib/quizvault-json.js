// QuizVault for EduQuiz 1.0.0, lib/exporters.js (MIT). See licenses/QuizVault-MIT.txt.
export function toJson(quiz) {
  return JSON.stringify(quiz, null, 2);
}
