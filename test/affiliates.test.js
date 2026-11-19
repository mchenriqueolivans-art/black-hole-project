"use strict";
// Pedido de afiliado do P3ninha (loja): validação, limite de envio e a mensagem do bot.
const test=require("node:test");
const assert=require("node:assert/strict");
process.env.MP_PAYMENTS_ENABLED="false";
const affiliates=require("../src/affiliates");

const ok={name:"  Ana   Souza ",social:"@anasouza",whatsapp:"(11) 91234-5678",email:"Ana@Gmail.com",consent:"1"};
test.beforeEach(()=>affiliates.resetForTests());

test("valida e normaliza os dados do formulário",()=>{
  assert.deepEqual(affiliates.validate(ok),{name:"Ana Souza",social:"@anasouza",whatsapp:"11912345678",email:"ana@gmail.com"});
  assert.throws(()=>affiliates.validate({...ok,name:"A"}),/nome/i);
  assert.throws(()=>affiliates.validate({...ok,social:""}),/rede social/i);
  assert.throws(()=>affiliates.validate({...ok,whatsapp:"1234"}),/WhatsApp/);
  assert.throws(()=>affiliates.validate({...ok,email:"ana@"}),/e-mail/i);
  assert.throws(()=>affiliates.validate({...ok,consent:""}),/concorda/i);
});

test("a mensagem do bot não deixa markdown nem menção do formulário passar",()=>{
  const data=affiliates.validate({...ok,name:"@everyone **negrito**",social:"[link](https://x.y) <@123456789012345678>"});
  const message=affiliates.buildMessage(data,{userId:"900000000000000001",displayName:"Ana_VLR"});
  const text=JSON.stringify(message.fields);
  assert.doesNotMatch(message.fields[0][1],/(^|[^\\])@everyone/);
  assert.doesNotMatch(message.fields[0][1],/(^|[^\\])\*\*/);
  assert.doesNotMatch(message.fields[1][1],/(^|[^\\])<@/);
  assert.match(text,/900000000000000001/,"mostra a conta do site que enviou");
  assert.equal(message.fields.length,5);
});

test("um pedido por conta a cada 10 minutos",()=>{
  const now=Date.now();
  affiliates.checkCooldown("1",now);
  affiliates.markSent("1",now);
  assert.throws(()=>affiliates.checkCooldown("1",now+60000),/já enviou/i);
  affiliates.checkCooldown("2",now+60000);
  affiliates.checkCooldown("1",now+affiliates.COOLDOWN_MS+1);
});

test("send entrega a mensagem pronta ao bot, no canal configurado",async()=>{
  const calls=[];
  affiliates.setSender(async(message,channel)=>{calls.push({message,channel});});
  await affiliates.send(affiliates.validate(ok),{userId:"900000000000000001",displayName:"Ana"});
  assert.equal(calls.length,1);
  assert.equal(calls[0].channel,"1573092492323196928");
  assert.match(calls[0].message.title,/afiliado/i);
  affiliates.setSender(async()=>{throw new Error("sem permissão");});
  await assert.rejects(()=>affiliates.send(affiliates.validate(ok),{}),/sem permissão/);
});
