import { findRule } from './rules.ts';

/**
 * La regla a la que remite un mensaje de la mesa cuando rechaza una orden, para enlazarla en el aviso.
 * Lee "regla 8c.2.1" o "reglas 7a y 7b" y se queda con la más precisa que tenga ventana (8c.2.1 → 8c.2 → 8c → 8);
 * los mensajes de fase o de turno remiten a la regla 15. Los del Avanzado no enlazan: su regla no es la del Básico.
 */
export function blockedRule(message: string): string | null {
  if (/Avanzado/.test(message)) return null;
  const cited = /reglas? (\d+[a-z]?(?:\.\d+)*)/.exec(message)?.[1];
  if (cited) {
    const parts = cited.split('.');
    while (parts.length > 0) {
      const id = parts.join('.');
      if (findRule(id)) return id;
      const bare = id.replace(/[a-z]$/, '');
      if (findRule(bare)) return bare;
      parts.pop();
    }
    const main = /^\d+/.exec(cited)?.[0];
    if (main && findRule(main)) return main;
  }
  return /^(Ahora es la fase|Es el turno de|Todos han acabado|Aún no han acabado)/.test(message) ? '15' : null;
}
