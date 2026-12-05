"use strict";
/*
 * Hidra AC — máquina virtual (Fase 2, 2026-12-05). Burla conhecida: rodar o Hidra numa VM (ela pega a senha da sala e
 * fica "ligada") e jogar com cheat no PC de verdade. O app já manda as informações do PC a cada abertura (modelo,
 * placa-mãe, BIOS, placa de vídeo, discos) e as VMs se entregam nesses nomes — sem mudar o app.
 * Só nomes fortes. Ficam de fora de propósito: adaptador de rede virtual (PC normal com VirtualBox/VMware instalado
 * tem) e "Msft Virtual Disk" (VHD montado num PC normal).
 * VM achada = alerta grave "Hidra rodando em máquina virtual" (não bane) e a senha da sala não sai para esse PC.
 */
const store=require("./store");

const SYSTEM_VM=/\b(?:vmware|virtualbox|vbox|innotek|qemu|bochs|seabios|parallels|xen|hvm domu|hyper-v|virtual machine|virtual platform|kvm|virtio|red hat qxl|440bx desktop reference)\b/i;
const DISK_VM=/\b(?:vbox|qemu|vmware|virtio|parallels)\b/i;
const REPEAT_MS=12*60*60*1000; // mesma VM no mesmo PC: um alerta a cada 12 h (o app manda o PC a cada abertura)

/** Onde a VM aparece nas informações do PC: {where, text} ou null. */
function vmOf(pc){
  if(!pc||typeof pc!=="object")return null;
  const fields=[["Modelo do PC",pc.system_model],["Placa-mãe",pc.board],["BIOS",pc.bios],["Placa de vídeo",pc.gpu]];
  for(const g of Array.isArray(pc.gpus)?pc.gpus:[])fields.push(["Placa de vídeo",g?.name]);
  for(const [where,text] of fields)if(text&&SYSTEM_VM.test(String(text)))return {where,text:String(text).slice(0,120)};
  for(const d of Array.isArray(pc.disks)?pc.disks:[])if(d?.model&&DISK_VM.test(String(d.model)))return {where:"Disco",text:String(d.model).slice(0,120)};
  return null;
}
/** O PC (linha de hidra_devices) é uma VM, pelas últimas informações que o app mandou? */
function isVmDevice(device){
  try{return Boolean(vmOf(JSON.parse(device?.pc_json||"{}")));}catch{return false;}
}
/** Chamado quando o app manda as informações do PC (1º sinal de cada abertura). */
function check(device,pc,{now=Date.now()}={}){
  const vm=vmOf(pc);
  if(!vm)return false;
  const hidra=require("./hidra-ac");
  if(store.row("SELECT 1 x FROM hidra_findings WHERE device_id=? AND code='VM_DETECTED' AND last_seen>?",device.id,now-REPEAT_MS))return false;
  hidra.addFindings(device,{findings:[{code:"VM_DETECTED",severity:"high",label:"Hidra rodando em máquina virtual",
    detail:vm.where+": "+vm.text+" · a senha da sala não sai para este PC"}]},{now});
  return true;
}

module.exports={vmOf,isVmDevice,check,SYSTEM_VM,DISK_VM};
