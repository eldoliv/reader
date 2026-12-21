// Gera um PDF de teste simples (N páginas com "Página X"), sem dependências.
// Uso: node gerar-pdf-teste.js <saida.pdf> [paginas]
const fs = require('fs');
const [saida, n = 8] = process.argv.slice(2);
const total = Number(n);
const objs = [];
const add = s => { objs.push(s); return objs.length; };
const catalogo = add(null), paginasObj = add(null), fonte = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
const kids = [];
for (let i = 1; i <= total; i++) {
  const txt = `BT /F1 36 Tf 140 520 Td (Livro de teste) Tj ET BT /F1 72 Tf 150 400 Td (Pagina ${i}) Tj ET 0.9 0.5 0 RG 6 w 40 40 515 762 re S`;
  const cont = add(`<< /Length ${txt.length} >>\nstream\n${txt}\nendstream`);
  kids.push(add(`<< /Type /Page /Parent ${paginasObj} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fonte} 0 R >> >> /Contents ${cont} 0 R >>`));
}
objs[catalogo - 1] = `<< /Type /Catalog /Pages ${paginasObj} 0 R >>`;
objs[paginasObj - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${total} >>`;
let pdf = '%PDF-1.4\n';
const offs = [];
objs.forEach((o, i) => { offs.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
const xref = Buffer.byteLength(pdf);
pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
pdf += `trailer\n<< /Size ${objs.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
fs.writeFileSync(saida, pdf);
console.log('ok', saida, total, 'páginas');
