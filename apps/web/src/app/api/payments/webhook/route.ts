import { signedEvent, checkout, testConfig } from '../../../../shop/stripe-test.mjs';
import { run } from '../../../../shop/transaction';

export async function POST(request: Request) {
  const config = testConfig(process.env);
  if (!config) return new Response(null,{status:404});
  const reader=request.body?.getReader();
  if(!reader) return new Response(null,{status:400});
  const chunks: Buffer[]=[];
  let size=0;
  let event;
  try {
    while(true) {
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>262144) { await reader.cancel(); return new Response(null,{status:413}); }
      chunks.push(Buffer.from(value));
    }
    event=signedEvent(Buffer.concat(chunks),request.headers.get('stripe-signature'),config);
  } catch { return new Response(null,{status:400}); }
  try {
    if(event) await checkout(run,event.id,'stripe-test',config,false,event.session);
    return new Response(null,{status:204});
  } catch { return new Response(null,{status:503}); }
}
