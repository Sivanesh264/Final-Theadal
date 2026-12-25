import { Languages } from 'lucide-react';
import { LANGUAGES } from '../utils/languages';

export default function LanguageSelect({ value, onChange }) {
  return <label className="assistant-language">
    <Languages size={14} aria-hidden="true" />
    <select aria-label="Assistant language" value={value} onChange={event => onChange(event.target.value)}>
      {LANGUAGES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
    </select>
  </label>;
}
