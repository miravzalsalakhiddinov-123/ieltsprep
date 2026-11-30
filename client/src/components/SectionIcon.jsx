import { BookOpen, Headphones, PenLine, Mic, FileText } from 'lucide-react';

// One icon per IELTS section, used everywhere a section is labelled so the
// app speaks a single icon language (lucide line icons) instead of a mix of
// emoji and SVGs.
export const SECTION_ICONS = { reading: BookOpen, listening: Headphones, writing: PenLine, speaking: Mic };

export function SectionIcon({ type, size = 14, ...rest }) {
  const Icon = SECTION_ICONS[type] || FileText;
  return <Icon size={size} strokeWidth={2} {...rest} />;
}

// Icon + label, inline. Falls back to the raw type if it's unknown.
export function SectionLabel({ type, label, size = 14 }) {
  const text = label || (type ? type[0].toUpperCase() + type.slice(1) : '');
  return (
    <span className="icon-text">
      <SectionIcon type={type} size={size} style={{ color: 'var(--text-muted)' }} />
      {text}
    </span>
  );
}
