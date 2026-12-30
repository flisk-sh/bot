import { expect, test } from 'bun:test';
import { PAGE } from '../src/rma.generated';
import { withHeader } from '../src/rma';

test('the message box of the board page gets the cursor when the page opens, and no other box does', () => {
  const served = withHeader(PAGE, 'https://jobs.flisk.si');
  expect(served).toContain('H("textarea",{id:"msg",autofocus:true,');
  expect(served.match(/autofocus:true/g)).toHaveLength(1);
});
