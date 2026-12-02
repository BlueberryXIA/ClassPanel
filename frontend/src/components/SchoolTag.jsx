import React from "react";

export default function SchoolTag({ schoolName, className = "" }) {
  const name = String(schoolName || "").trim();
  if (!name) return null;
  return <span className={"school-tag " + className}>{name}</span>;
}
