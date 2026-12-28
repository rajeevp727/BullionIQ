import test from 'node:test';
import assert from 'node:assert/strict';
import {statement,workbook} from './portfolio-report.js';
const row={metal:'gold',weightGrams:1,totalPaid:123,purity:'=2+2<&',notes:'SECRET',jeweller:'SELLER'};
test('Excel data uses inline strings, excludes free text and preserves numeric amounts',()=>{
 const zip=Buffer.from(workbook([row])).toString();
 assert.ok(zip.startsWith('PK'));
 assert.match(zip,/inlineStr.*=2\+2&lt;&amp;/);
 assert.match(zip,/<v>123<\/v>/);
 assert.doesNotMatch(zip,/SECRET|SELLER|<f>/);
});
test('PDF paginates with a valid cross-reference pointer and no seller or notes',()=>{
 const pdf=Buffer.from(statement(Array(28).fill(row))).toString();
 assert.match(pdf,/\/Count 2 /);
 assert.equal(pdf.slice(Number(pdf.match(/startxref\n(\d+)/)[1]),Number(pdf.match(/startxref\n(\d+)/)[1])+4),'xref');
 assert.doesNotMatch(pdf,/SECRET|SELLER/);
});
