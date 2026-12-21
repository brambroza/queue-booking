import { Fragment } from 'react';

/**
 * Render a dictionary text that marks emphasis with `**double stars**`, so a
 * translated sentence can keep its bold part wherever the language puts it.
 * @param props.text Text with zero or more `**bold**` runs.
 */
export function BoldText({ text }: { text: string }) {
  const parts = text.split('**');
  return (
    <>
      {parts.map((part, index) => (index % 2 === 1 ? <b key={index}>{part}</b> : <Fragment key={index}>{part}</Fragment>))}
    </>
  );
}
