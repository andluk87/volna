export const loginCountries=[['RU','7'],['KZ','7'],['BY','375'],['UA','380'],['US','1'],['GB','44'],['DE','49'],['FR','33'],['TR','90'],['AM','374'],['GE','995'],['AZ','994'],['UZ','998'],['KG','996'],['TJ','992'],['IL','972']];
export function loginSecret(){const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
// A pasted international number replaces the selected prefix, even for countries
// outside the short dropdown. Non-listed calling codes are two or three digits.
const twoDigitCodes=new Set('20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98'.split(' '));
export function splitDesktopNumber(input,country){
 const value=input.trimStart();
 if(!value.startsWith('+'))return {number:value.replace(/[^0-9 ()-]/g,'')};
 const digits=value.replace(/\D/g,'');
 const prefix=digits.slice(0,/^[17]/.test(digits)?1:twoDigitCodes.has(digits.slice(0,2))?2:3);
 if(digits.length<3&&!/^[17]/.test(digits)&&!twoDigitCodes.has(prefix))return {number:'+'+digits};
 const match=loginCountries.find(([id,code])=>id===country&&code===prefix)||loginCountries.find(([,code])=>code===prefix);
 return {country:match?.[0]||'other',prefix,number:digits.slice(prefix.length)};
}
export function desktopPhone(prefix,number){
 const country=String(prefix).replace(/^\+/,'');
 if(!/^[1-9]\d{0,3}$/.test(country)||!/^[0-9 ()-]+$/.test(number))throw Error('phone');
 let national=number.replace(/\D/g,'');
 if(country==='7'&&/^[78]\d{10}$/.test(national))national=national.slice(1);
 const value='+'+country+national;
 if(!/^\+[1-9]\d{7,14}$/.test(value))throw Error('phone');
 return value;
}
export const desktopDefaults={language:'ru',autoUpdate:true,beta:false,tray:true,monochrome:false,taskbar:true,systemFrame:false,systemAccent:false,systemScale:true,scale:1};
