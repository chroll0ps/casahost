import { AlertCircle, ImagePlus, Trash2, UploadCloud } from 'lucide-react';
import { useId, useRef, useState, type ChangeEvent } from 'react';
import { IconButton } from './button';

const allowedImageTypes = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024;

export function ImageUploader() {
  const id = useId();
  const errorId = `${id}-error`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resetInput = () => {
    if (inputRef.current) inputRef.current.value = '';
  };
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextFile = event.target.files?.[0];
    setFile(null);
    setError(null);
    if (!nextFile) return;
    if (!allowedImageTypes.has(nextFile.type)) {
      setError('Unsupported file type. Choose a PNG, JPG, or WEBP image.');
      resetInput();
      return;
    }
    if (nextFile.size > MAX_IMAGE_SIZE_BYTES) {
      setError('Image is larger than 10 MB. Choose a smaller file.');
      resetInput();
      return;
    }
    setFile(nextFile);
  };
  const remove = () => { setFile(null); setError(null); resetInput(); };

  return <div>
    {file ? <div className="flex items-center gap-3 rounded-[10px] border border-[#FFD8C3] bg-[var(--ch-brand-tint)] p-3"><span className="grid size-10 place-items-center rounded-lg bg-[var(--ch-brand-soft)] text-[var(--ch-brand)]"><ImagePlus className="size-5" /></span><span className="min-w-0 flex-1"><strong className="block truncate text-[10px]">{file.name}</strong><span className="text-[9px] text-[var(--ch-text-secondary)]">{Math.ceil(file.size / 1024)} KB · Ready to upload</span></span><IconButton label="Remove selected image" onClick={remove} className="size-8"><Trash2 className="size-3.5" /></IconButton></div> : <label htmlFor={id} className={`relative grid min-h-28 cursor-pointer place-items-center rounded-[10px] border border-dashed bg-[var(--ch-surface-subtle)] p-4 text-center transition hover:border-[var(--ch-brand)] hover:bg-[var(--ch-brand-tint)] focus-within:shadow-[var(--ch-focus)] ${error ? 'border-[var(--ch-danger)]' : 'border-[var(--ch-border-strong)]'}`}><input ref={inputRef} id={id} type="file" accept="image/png,image/jpeg,image/webp" aria-describedby={error ? errorId : undefined} className="absolute inset-0 cursor-pointer opacity-0" onChange={handleChange} /><span className="pointer-events-none"><UploadCloud className="mx-auto size-5 text-[var(--ch-brand)]" /><strong className="mt-2 block text-[10px]">Choose an approved image</strong><span className="mt-1 block text-[9px] text-[var(--ch-text-secondary)]">PNG, JPG or WEBP · max 10 MB</span></span></label>}
    {error && <p id={errorId} role="alert" className="mt-2 flex items-start gap-1.5 text-[9px] leading-4 text-[var(--ch-danger)]"><AlertCircle className="mt-0.5 size-3 shrink-0" />{error}</p>}
  </div>;
}
