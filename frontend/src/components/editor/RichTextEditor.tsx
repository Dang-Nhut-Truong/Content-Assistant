import { useEffect } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import clsx from 'clsx';
import { Bold, Heading2, Heading3, Italic, Link2, List, ListOrdered, Quote, Redo2, Undo2, Unlink } from 'lucide-react';

/** WYSIWYG editor producing clean HTML (paragraphs, headings, lists, quotes, links). */
export function RichTextEditor({
  value,
  onChange,
  placeholder = 'Write the Finnish article…',
  editable = true,
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  editable?: boolean;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, link: { openOnClick: false, autolink: true } }),
      Placeholder.configure({ placeholder }),
    ],
    content: value || '',
    editable,
    editorProps: { attributes: { class: 'prose prose-slate max-w-none prose-headings:font-semibold' } },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : editor.getHTML()),
  });

  // Sync external value changes (e.g. after a new translation)
  useEffect(() => {
    if (editor && value !== (editor.isEmpty ? '' : editor.getHTML())) {
      editor.commands.setContent(value || '', { emitUpdate: false });
    }
  }, [value, editor]);

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editable, editor]);

  return (
    <div className={clsx('overflow-hidden rounded-lg border border-slate-300 bg-white focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20', !editable && 'bg-slate-50')}>
      {editor && editable && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const btn = (active: boolean, onClick: () => void, icon: React.ReactNode, label: string) => (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={clsx('rounded p-1.5 transition', active ? 'bg-brand-100 text-brand-700' : 'text-slate-600 hover:bg-slate-100')}
    >
      {icon}
    </button>
  );
  const setLink = () => {
    const prev = editor.getAttributes('link').href as string | undefined;
    const url = window.prompt('Link URL', prev ?? 'https://');
    if (url === null) return;
    if (url === '') editor.chain().focus().unsetLink().run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50 px-2 py-1">
      {btn(editor.isActive('heading', { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), <Heading2 className="size-4" />, 'Heading')}
      {btn(editor.isActive('heading', { level: 3 }), () => editor.chain().focus().toggleHeading({ level: 3 }).run(), <Heading3 className="size-4" />, 'Subheading')}
      <span className="mx-1 h-5 w-px bg-slate-200" />
      {btn(editor.isActive('bold'), () => editor.chain().focus().toggleBold().run(), <Bold className="size-4" />, 'Bold')}
      {btn(editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run(), <Italic className="size-4" />, 'Italic')}
      {btn(editor.isActive('link'), setLink, <Link2 className="size-4" />, 'Link')}
      {editor.isActive('link') && btn(false, () => editor.chain().focus().unsetLink().run(), <Unlink className="size-4" />, 'Remove link')}
      <span className="mx-1 h-5 w-px bg-slate-200" />
      {btn(editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run(), <List className="size-4" />, 'Bullet list')}
      {btn(editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run(), <ListOrdered className="size-4" />, 'Numbered list')}
      {btn(editor.isActive('blockquote'), () => editor.chain().focus().toggleBlockquote().run(), <Quote className="size-4" />, 'Quote')}
      <span className="mx-1 h-5 w-px bg-slate-200" />
      {btn(false, () => editor.chain().focus().undo().run(), <Undo2 className="size-4" />, 'Undo')}
      {btn(false, () => editor.chain().focus().redo().run(), <Redo2 className="size-4" />, 'Redo')}
    </div>
  );
}
