const DEFAULT_LIMITS = Object.freeze({ maxStudents: 60, maxTeachers: 15 });

function studentCount(payload) {
  if (!payload || typeof payload !== "object") return 0;
  if (Array.isArray(payload.birthdays)) return payload.birthdays.length;
  if (Array.isArray(payload.students)) return payload.students.length;
  return 0;
}

function teacherCount(payload) {
  return payload && Array.isArray(payload.teachers) ? payload.teachers.length : 0;
}

function limitsFromRow(row) {
  return {
    maxStudents: Number(row && row.max_students != null ? row.max_students : DEFAULT_LIMITS.maxStudents),
    maxTeachers: Number(row && row.max_teachers != null ? row.max_teachers : DEFAULT_LIMITS.maxTeachers)
  };
}

/**
 * 只阻止“继续增加”超过上限；已经超限的班级仍可编辑或删除。
 */
function limitViolation(nextPayload, currentPayload, limits) {
  const maxStudents = Number(limits && limits.maxStudents != null ? limits.maxStudents : DEFAULT_LIMITS.maxStudents);
  const maxTeachers = Number(limits && limits.maxTeachers != null ? limits.maxTeachers : DEFAULT_LIMITS.maxTeachers);
  const nextStudents = studentCount(nextPayload);
  const currentStudents = studentCount(currentPayload);
  if (nextStudents > maxStudents && nextStudents > currentStudents) {
    return `每班最多 ${maxStudents} 位学生`;
  }
  const nextTeachers = teacherCount(nextPayload);
  const currentTeachers = teacherCount(currentPayload);
  if (nextTeachers > maxTeachers && nextTeachers > currentTeachers) {
    return `每班最多 ${maxTeachers} 位教师`;
  }
  return "";
}

module.exports = { DEFAULT_LIMITS, studentCount, teacherCount, limitsFromRow, limitViolation };
