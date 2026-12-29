import React, {memo,useId} from 'react';

// The same coastline is used at two sizes. No remote images or runtime animations.
export default memo(function VolnaCoast({compact=false}){
 const key=useId().replace(/:/g,'');
 const id=name=>key+name, paint=name=>'url(#'+id(name)+')';
 return <svg className="volna-coast" aria-hidden="true" focusable="false"
   viewBox={compact?'87 215 525 402':'0 0 680 860'} preserveAspectRatio="xMidYMid slice">
  <defs>
   <linearGradient id={id('sky')} x2="0" y2="1">
    <stop stopColor="#0d275c"/><stop offset=".34" stopColor="#1268bc"/>
    <stop offset=".74" stopColor="#62d7ee"/><stop offset="1" stopColor="#fff4d6"/>
   </linearGradient>
   <linearGradient id={id('sea')} x2=".12" y2="1">
    <stop stopColor="#54c8e9"/><stop offset=".38" stopColor="#1975cb"/>
    <stop offset=".87" stopColor="#133b86"/><stop offset="1" stopColor="#102d68"/>
   </linearGradient>
   <linearGradient id={id('light')} x1="0" y1="0" x2="1" y2=".44">
    <stop stopColor="#f4ffc8" stopOpacity="0"/><stop offset="1" stopColor="#fcffe7" stopOpacity=".78"/>
   </linearGradient>
   <linearGradient id={id('winds')} x2=".15" y2="1">
    <stop stopColor="#19ffff" stopOpacity="0"/><stop offset="1" stopColor="#80ffe0" stopOpacity=".75"/>
   </linearGradient>
   <linearGradient id={id('shore')} x2=".25" y2="1">
    <stop stopColor="#336894"/><stop offset=".5" stopColor="#153c77"/><stop offset="1" stopColor="#102b55"/>
   </linearGradient>
   <radialGradient id={id('glow')}>
    <stop stopColor="white" stopOpacity=".8"/><stop offset=".15" stopColor="#d2fff9" stopOpacity=".32"/><stop offset="1" stopColor="#d2fff9" stopOpacity="0"/>
   </radialGradient>
   <path id={id('bird')} d="M-15 -4Q-4 -5 0 2Q5 -4 15 -2Q5 -2 0 5Q-5 -2 -15 -4"/>
  </defs>
  <path fill={paint('sky')} d="M0 0H680V464H0z"/>
  <g fill={paint('winds')}>
   <path opacity=".6" d="M0 0H680V39C481 128 388 71 278 167S64 164 0 257Z"/>
   <path opacity=".42" d="M0 0H680V59C524 94 418 59 288 144S81 99 0 230Z"/>
   <path opacity=".38" d="M680 202C446 156 435 237 282 267C400 202 425 115 680 66Z"/>
  </g>
  <g fill="#eaffff">
   {Array.from({length:72},(_,n)=><circle key={n} cx={(n*287+43)%677} cy={20+(n*n*211+91)%218} r={n%7===0?1.55:.85} opacity={.3+(n%10)*.065}/>)}
   <path d="M345 71l1.5 6.5L353 79l-6.5 1.5L345 87l-1.5-6.5L337 79l6.5-1.5Zm-167 94 1.2 5 5 1.3-5 1.2-1.2 5-1.3-5-5-1.2 5-1.3Z"/>
   <circle cx="221" cy="298" r="151" fill={paint('glow')}/>
   <circle cx="221" cy="298" r="42" fill="#fffae5"/>
   <path opacity=".58" d="M0 314H250L198 310 165 309 122 299 83 301 50 292 0 289ZM285 338H0V326L91 329 113 333 185 332ZM680 270H495L540 267 573 257 596 259 650 248 680 251Z"/>
  </g>
  <g fill="#195482">
   <use href={'#'+id('bird')} transform="translate(321 282) rotate(-17) scale(.8)"/>
   <use href={'#'+id('bird')} transform="translate(348 260) rotate(7) scale(.6)"/>
   <use href={'#'+id('bird')} transform="translate(363 294) rotate(-9) scale(.45)"/>
  </g>
  <path fill="#8ecce0" d="M0 408l93-42 45 12 54-22 12 4 22-11 38 29 20-6 69 29 60-27 21 9 44-12 93-57 43 23 66-29v153H0Z"/>
  <path fill="#d2f3fa" d="m138 378 54-22 12 4 22-11 38 29-19-9 5 7-24-19-8 12-10-3-14 3 6-7-11-2Zm398-42 35-22 43 23-22-7 14 19-33-23 4 22-17-15-22 17 12-17Z"/>
  <path fill="#56a8ce" d="M0 357l45-17 45 6 80 37 37 8 20 12 58 8 30 20 112-12 78-31 60-9 79-43 36 4v125H0Z"/>
  <path fill="#387eb5" d="M0 333l65 25 31 22 58 15 31 20 56 13 20 17H0ZM680 342 635 379 507 416 417 449H680Z"/>
  <path fill="#22568c" d="M0 372 38 385 65 410 117 420 146 436 194 445H0Z"/>
  <path fill={paint('sea')} d="M0 445H680V860H0z"/>
  <g fill="#acf8fc" opacity=".8"><path d="M0 455h383l-29 3H0Zm161 14h144l-33 2h-98Zm27 14h70l-27 3-88-1Z"/>
   {Array.from({length:27},(_,n)=><path key={n} d={`M${196+(n*113)%65-n*1.6} ${450+n*3+n*n*.14}h${18+n%6*5+n*1.4}l-18 2h-44Z`} opacity={1-n/31}/>)}
  </g>
  <path d="M445 311L59 206 0 333Z" fill={paint('light')} opacity=".58"/>
  <g transform="translate(445 310)">
   <path fill="#fffbed" d="M-11 13H11L23 125H-22Z"/>
   <path fill="#ed5d46" d="M-13 34H13L15 56H-15ZM-18 80H18L20 102H-20Z"/>
   <path opacity=".38" fill="#315877" d="M0 13H11L23 125H-4Z"/>
   <path fill="#0b325f" d="M-17 9H17L11 19H-11ZM-14-10L0-21 14-10ZM-12-10H12V9H-12Z"/>
   <path stroke="#17385a" strokeWidth="2" d="M0-20V-30M-17 9V0M17 9V0M-17 1H17"/>
   <path fill="#ffed87" d="M-9-7H9V7H-9Z"/>
   <circle fill={paint('glow')} r="46"/><circle fill="#fff" r="6"/>
   <path fill="#1b4264" d="M-6 21H-2V30H-6ZM-8 64H-4V73H-8ZM-12 112h7v13h-7Z"/>
  </g>
  <path fill="#fff1d2" d="M470 412H516V434H470ZM379 429H406V443H379Z"/>
  <path fill="#ac4037" d="M464 413 478 401H507L521 413ZM374 430 383 421H403L411 430Z"/>
  <path fill="#233e64" d="M481 413H516V434H481ZM387 430H406V443H387Z"/>
  <path stroke="#ffc46d" strokeWidth="5" d="M493 419V425M505 419V425M399 432V436"/>
  <path fill={paint('shore')} d="M680 365 612 390 589 413 544 419 525 431 482 432 466 424 433 423 409 435 377 436 350 452 310 460 284 472H680Z"/>
  <path fill="#103162" d="M680 380 617 406 638 403 570 436 527 439 500 451 461 441 412 442 370 463 337 459 356 453 308 465 298 471 575 482 623 471 680 474Z"/>
  <path fill="#629db1" d="M305 468 350 452 377 436 409 435 439 423 417 438 382 441 369 447 379 446 355 457ZM518 436 557 418 589 413 558 424Z"/>
  <path fill="#122d60" d="M680 445 625 445 562 470 518 480 509 490 406 499H680Z"/>
  <path fill="#78e0f6" d="M254 472H395L329 475ZM376 499H587L492 502ZM535 519H680V523ZM0 483H117L57 486H0Z"/>
  <path fill="#2fb3de" d="M0 524Q112 532 227 504Q163 531 0 557ZM680 548Q563 516 453 554Q556 533 680 582Z"/>
  <g transform="translate(282 554)">
   <path fill="#164162" d="M-46-1L44-5 30 5H-34Z"/>
   <path stroke="#276897" strokeWidth="2" d="M5-5V-94"/>
   <path fill="#fff" d="M0-88Q-9-52-43-10L0-13Z"/>
   <path fill="#b5ecff" d="M-43-10Q-7-24 0-88V-13Z"/>
   <path fill="#ffedbb" d="M9-77Q34-48 38-16L9-13Z"/>
   <path fill="#ff8153" d="M6-94L-10-89 6-87Z"/>
   <path fill="#e0fbff" d="M-36 5H60L21 8H-65ZM-15 12H35L-3 15H-31Z"/>
  </g>
  <path fill="#2388ca" d="M680 626Q582 542 379 600Q95 695 0 598V760H680Z"/>
  <path fill="#0b5ab8" d="M680 617Q598 582 478 625T219 662Q65 653 0 583V860H680Z"/>
  <path fill="#52d9ef" d="M0 599Q151 733 426 627Q128 753 0 621ZM680 652Q612 623 485 664Q590 616 680 638Z"/>
  <path fill="#133e90" d="M0 668C247 651 286 810 680 673V860H0Z"/>
  <path fill="#1167be" d="M0 677Q178 695 265 747T680 699C284 968 186 728 0 706Z"/>
  <path fill="#0b2a68" d="M0 774Q182 710 331 800T680 764V860H0Z"/>
  <path fill="#0c2450" d="M680 728Q488 934 0 799V860H680Z"/>
 </svg>;
});
