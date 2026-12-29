const rules=new Intl.PluralRules('ru');
function label(one,few,many){
 const forms={one,few,many};
 return count=>count+' '+(forms[rules.select(count)]||many);
}
export const chatCount=label('чат','чата','чатов');
export const voteCount=label('голос','голоса','голосов');
export const memberCount=label('участник','участника','участников');
