import { useId } from 'react'
import './CollectibleArt.css'

export default function CollectibleArt({ item, className = '' }) {
  const goldId = useId()
  if (!item) return null
  if (item.imageUrl) return <img className={`collectible-art ${className}`} src={item.imageUrl} alt={item.name} />
  if (item.shape === 'golden-poop') return <svg className={`collectible-art golden-poop-art ${className}`} viewBox="0 0 160 150" role="img" aria-label={`${item.name}，上方飘着烟雾`}>
    <defs><linearGradient id={goldId} x1="0" y1="0" x2="1" y2=".35"><stop stopColor="#a76a0c"/><stop offset=".28" stopColor="#ffe994"/><stop offset=".5" stopColor="#eebc35"/><stop offset=".72" stopColor="#fff0a5"/><stop offset="1" stopColor="#b67b15"/></linearGradient></defs>
    <ellipse cx="80" cy="134" rx="44" ry="7" fill="#000" opacity=".18"/>
    <g fill="none" stroke="#d8d6cd" strokeWidth="4" strokeLinecap="round" className="poop-smoke">
      <path d="M64 50c-13-12 12-16 2-29"/><path d="M81 43c-13-13 14-19 4-33"/><path d="M99 49c-11-11 13-15 4-27"/>
    </g>
    <g fill={`url(#${goldId})`} stroke="#b47b1b" strokeWidth="1.5">
      <path d="M59 76c-2-12 14-16 20-22 6-6 2-14 2-14 18 6 22 18 14 29 14 0 22 9 19 18 20 6 26 23 12 34-13 11-80 12-94-1-12-13-4-28 13-33-2-7 4-12 14-11Z"/>
      <path d="M45 87c16 10 47 12 69 0M36 111c20 13 66 13 89 1M59 76c12 6 26 6 39-1" fill="none" stroke="#ba801b" strokeWidth="3"/>
      <path d="M47 101c13 5 32 7 47 5M68 65l7-5" fill="none" stroke="#fff4bd" strokeWidth="4" strokeLinecap="round"/>
    </g>
  </svg>
  const color = item.color
  return <svg className={`collectible-art ${className}`} viewBox="0 0 160 150" role="img" aria-label={item.name}>
    <ellipse cx="80" cy="132" rx="46" ry="8" fill="#000" opacity=".2" />
    <g stroke="#322d26" strokeWidth="2" strokeLinejoin="round" fill={color}>
      {item.shape === 'case' && <><path d="M33 56 48 47h74l10 12v61H33Z" /><rect x="31" y="59" width="95" height="60" rx="7" /><path d="M65 58V44h31v14M51 60v59m53-59v59" fill="none" stroke="#d4c097" strokeWidth="6"/><rect x="72" y="80" width="13" height="10" fill="#e2d3a2" /></>}
      {item.shape === 'book' && <><path d="m38 36 61-7 27 17v80l-63 7-25-16Z" fill="#e8ddbf"/><path d="m36 32 28 16 63-9v12l-61 8-29-17v78l29 13 63-8v8l-65 8-29-18Z"/><path d="M64 51v80" fill="none"/><path d="m78 70 33-4m-33 14 24-3m-24 14 33-4" stroke="#b08957" fill="none"/></>}
      {item.shape === 'planet' && <><path d="M80 108v18m-25 2h50" strokeWidth="6"/><circle cx="80" cy="74" r="35"/><ellipse cx="80" cy="75" rx="59" ry="14" fill="none" stroke="#d5bf90" strokeWidth="7" transform="rotate(-24 80 75)"/><path d="M63 48q25 15 33 50" fill="none" opacity=".4"/></>}
      {item.shape === 'vase' && <><path d="M65 53h30l-5 27q32 40-10 45-41-5-9-45Z"/><path d="M79 57V29m0 18q-31-2-21-20 19 0 21 20m0-12q23-1 19-17-18-3-19 17" fill="#799b78" stroke="#799b78"/><ellipse cx="80" cy="57" rx="15" ry="5" fill="#4c6656"/></>}
      {item.shape === 'telescope' && <><path d="M80 84v12m0 0-29 36m29-36 29 36m-29-36v39" stroke="#ab945e" strokeWidth="5"/><path d="m34 56 83-32 12 32-83 32Z"/><ellipse cx="124" cy="40" rx="8" ry="18" fill="#7daba9" transform="rotate(-20 124 40)"/><path d="m47 51 11 32m48-55 12 32" fill="none" stroke="#d9c796" strokeWidth="7"/></>}
      {item.shape === 'crystal' && <><path d="m40 115 5-55 20-24 24 33-5 55Z"/><path d="m69 124 4-88 23-22 20 38-12 69Z"/><path d="m97 127 10-50 18-20 13 32-10 33Z"/><path d="m96 14-4 105M65 36l-6 81m66-60-6 65" fill="none" stroke="#cdf4f1" opacity=".7"/></>}
      {item.shape === 'clock' && <><path d="M53 116V51a27 27 0 0 1 54 0v65Z"/><path d="M45 119h70v11H45Z" fill="#bfa26d"/><circle cx="80" cy="63" r="22" fill="#ecdfb9"/><path d="M80 47v18l11 9M80 90v22" fill="none" stroke="#7b684b" strokeWidth="3"/><circle cx="80" cy="109" r="8" fill="#d4bc81"/></>}
      {item.shape === 'armillary' && <><path d="M80 104v20m-24 5h48" strokeWidth="7"/><circle cx="80" cy="65" r="39" fill="none" stroke={color} strokeWidth="5"/><ellipse cx="80" cy="65" rx="22" ry="45" fill="none" stroke={color} strokeWidth="4" transform="rotate(38 80 65)"/><ellipse cx="80" cy="65" rx="46" ry="15" fill="none" stroke={color} strokeWidth="4" transform="rotate(-20 80 65)"/><circle cx="80" cy="65" r="14"/></>}
      {item.shape === 'cup' && <><path d="M50 34h60q-1 47-30 52-29-5-30-52Z"/><path d="M50 44H31q0 31 29 31m50-31h19q0 31-29 31" fill="none" stroke={color} strokeWidth="7"/><path d="M80 83v28m-22 4h44v13H58Z" strokeWidth="7"/><path d="m65 43 3 19" stroke="#fff4be" strokeWidth="4"/></>}
      {item.shape === 'heart' && <><path d="M80 110 40 70q-20-40 13-43 17-1 27 17 10-18 27-17 33 3 13 43Z"/><path d="m80 44-18 31 18 35 18-35Z" fill="#f1a27c"/><path d="m46 67 34-23 34 23M80 110v17m-25 3h50" fill="none" stroke="#d1b36d" strokeWidth="3"/></>}
      {item.shape === 'paper-plane' && <>
        <path d="M80 94v29m-25 5h50" fill="none" stroke="#b39a66" strokeWidth="5"/>
        <path d="m22 59 116-32-35 78-22-29-29 16 4-24Z" fill="#e9efdf"/>
        <path d="m22 59 59 17 57-49-82 41-4 24 22-19"/><path d="m81 76 22 29 35-78Z" fill="#aec6c8"/>
        <path d="m42 54 57-16" fill="none" stroke="#fffbed" strokeWidth="3"/>
      </>}
      {item.shape === 'pencil-cup' && <>
        <g strokeWidth="1.5"><path d="m46 86-9-48 4-14 9 11 9 49Z" fill="#c4776d"/><path d="m64 84-2-57 6-14 6 14 2 57Z" fill="#d9b85f"/><path d="m81 84 5-54 8-12 5 13-5 54Z" fill="#8cab87"/><path d="m99 85 13-46 10-10 2 15-13 46Z" fill="#7ba6c5"/><path d="m37 38 4-14 9 11m12-8 6-14 6 14m12 3 8-12 5 13m13 8 10-10 2 15" fill="#ecddbb"/></g>
        <path d="M44 70h72l-7 53q-29 12-58 0Z"/><ellipse cx="80" cy="70" rx="36" ry="9" fill="#8b674b"/>
        <path d="m51 76 5 43m10-39 2 42m13-41v43m15-44-2 42m15-46-5 43" fill="none" stroke="#edc99a" strokeWidth="3"/>
      </>}
      {item.shape === 'sailboat' && <>
        <path d="M27 100h106l-18 23H48Z" fill="#9c7555"/><path d="M30 105h99M78 99V23" fill="none" stroke="#dbc294" strokeWidth="4"/>
        <path d="M73 34 33 92h40Z" fill="#efe3bb"/><path d="m84 44 41 48H84Z"/>
        <path d="m79 23 19 6-19 8" fill="#c47768"/><path d="M34 130q12-7 24 0t24 0 24 0 24 0" fill="none" stroke="#90bdc2" strokeWidth="3"/>
      </>}
      {item.shape === 'camera' && <>
        <path d="M32 59q-13-36 15-37h63q25 0 14 38" fill="none" stroke="#8e765d" strokeWidth="5"/>
        <rect x="27" y="51" width="107" height="72" rx="9"/><path d="M28 72h105v29H28Z" fill="#454c48"/>
        <path d="m58 51 8-14h33l8 14Z" fill="#d4c5a2"/><rect x="36" y="42" width="15" height="9" rx="2" fill="#d4c5a2"/>
        <circle cx="84" cy="87" r="28" fill="#bcaa80"/><circle cx="84" cy="87" r="21" fill="#343f43"/><circle cx="84" cy="87" r="13" fill="#6d9eab"/>
        <path d="m78 77-5 8" fill="none" stroke="#c8e8df" strokeWidth="4" strokeLinecap="round"/><rect x="112" y="59" width="13" height="9" rx="2" fill="#b6cfc6"/>
      </>}
      {item.shape === 'cactus' && <>
        <path d="M39 96h81l-9 28H48Z" fill="#bc8d66"/><ellipse cx="80" cy="96" rx="40" ry="8" fill="#8e6c4e"/>
        <path d="M69 96V39q0-19 13-19t13 19v57M69 72H53q-13 0-13-13V46q0-9 8-9t8 9v12h13m26 18h13q14 0 14-14V48q0-8-8-8t-8 8v12H95"/>
        <path d="M81 34v52M45 47l6 3m-4 13 6-2m57-10 7 1m-9 17 7-2" fill="none" stroke="#d9e7b4" strokeWidth="2"/>
        <path d="m82 23-10-8 8-9 7 8 9-3 4 9-10 6" fill="#e3a0a0"/><circle cx="85" cy="18" r="4" fill="#edce84"/>
      </>}
      {item.shape === 'windmill' && <>
        <path d="m59 61 39-2 14 67H44Z" fill="#d9cbae"/><path d="m49 63 29-34 32 34Z"/>
        <path d="M69 126V104q0-15 11-15t11 15v22" fill="#77644d"/><rect x="70" y="73" width="16" height="14" rx="2" fill="#91b8bd"/>
        <g transform="rotate(-18 80 59)" fill="#ece4c7" stroke="#8c7650"><path d="M75 53V13h17v40ZM85 54h40v17H85ZM85 65v40H68V65ZM75 64H35V47h40Z"/><path d="M81 15v37m6 8h35m-44 7v35M72 56H38" fill="none" strokeWidth="3"/></g>
        <circle cx="80" cy="59" r="8" fill="#baa16c"/>
      </>}
      {item.shape === 'teapot' && <>
        <ellipse cx="80" cy="125" rx="39" ry="5" fill="#c6b78f"/>
        <path d="M102 62q44-10 35 22-5 20-31 17" fill="none" stroke="#8fb5ac" strokeWidth="10"/>
        <path d="M54 73 25 56l4 25 26 24"/><path d="M55 64q-21 51 21 59h17q38-14 13-59Z"/>
        <ellipse cx="81" cy="63" rx="30" ry="7" fill="#d2dfc8"/><path d="M60 60q2-16 21-16t21 16Z"/>
        <ellipse cx="81" cy="44" rx="8" ry="5" fill="#ccb77d"/><path d="M62 83q-6 21 7 28" fill="none" stroke="#d9e8d7" strokeWidth="4" strokeLinecap="round"/>
        <path d="M76 31q-9-7 2-14m16 16q-8-6 1-13" fill="none" stroke="#bcbeb4" strokeWidth="3"/>
      </>}
      {item.shape === 'mushroom-house' && <>
        <path d="m52 70-4 52q33 12 66-1l-6-51Z" fill="#ecdfb6"/><path d="M30 70q6-43 49-46 47 2 53 46-45 14-102 0Z"/>
        <ellipse cx="58" cy="48" rx="10" ry="7" fill="#f4e7c7"/><ellipse cx="94" cy="39" rx="9" ry="6" fill="#f4e7c7"/><ellipse cx="111" cy="59" rx="7" ry="5" fill="#f4e7c7"/>
        <path d="M60 125v-22q0-16 12-16t12 16v25Z" fill="#926d4c"/><circle cx="78" cy="110" r="2" fill="#e3cc89"/>
        <circle cx="99" cy="91" r="10" fill="#b2d0cb"/><path d="M89 91h20m-10-10v20" fill="none" stroke="#8a7651"/>
        <path d="m35 126-5-12m7 12 5-9m80 7 6-14m-1 15 7-6" fill="none" stroke="#8aab77" strokeWidth="3"/>
      </>}
      {item.shape === 'rocket' && <>
        <path d="m61 105 2 17 10-6 8 18 9-18 9 6 2-17Z" fill="#e7ba66"/>
        <path d="m61 77-20 19v25l23-17m35-27 20 19v25l-23-17" fill="#a97868"/>
        <path d="M61 104V59q0-26 19-43 19 17 19 43v45Z"/><path d="M64 45q5-17 16-29 12 13 17 29Z" fill="#d7d9c5"/>
        <circle cx="80" cy="65" r="13" fill="#d9c28c"/><circle cx="80" cy="65" r="9" fill="#365d77"/><path d="m76 61-2 5" fill="none" stroke="#c0e1e5" strokeWidth="3"/>
        <path d="M61 97h38" fill="none" stroke="#e8d7a8" strokeWidth="5"/>
      </>}
      {item.shape === 'submarine' && <>
        <path d="M43 62h66q26 0 26 25t-26 25H44q-26 0-26-25t25-25Z"/>
        <path d="M62 62V46h35v16M78 45V29h18v8" fill="none" stroke="#8d8062" strokeWidth="7"/>
        <path d="m132 86 13-14v29Z" fill="#b28f55"/><path d="M37 64h73m-73 44h73" fill="none" stroke="#efdb98" strokeWidth="3"/>
        {[47, 78, 109].map(x => <g key={x}><circle cx={x} cy="87" r="12" fill="#9e8457"/><circle cx={x} cy="87" r="8" fill="#73a5b6"/><path d={`m${x - 2} 83-2 4`} fill="none" stroke="#d1e8e4" strokeWidth="2"/></g>)}
        <path d="M49 113v9h14m35-9v9h14" fill="none" stroke="#7b8171" strokeWidth="5"/><circle cx="36" cy="36" r="4" fill="none" stroke="#a1cad0"/><circle cx="43" cy="23" r="3" fill="none" stroke="#a1cad0"/>
      </>}
      {item.shape === 'jellyfish' && <>
        <path d="M49 77q-13 15 0 27t-3 23m18-48q-12 17 1 32t-1 21m18-53q12 18-1 30t0 25m17-55q13 14 0 28t2 20m14-50q12 16-1 28t4 20" fill="none" stroke="#a6a1d5" strokeWidth="5" strokeLinecap="round"/>
        <path d="M34 75q0-45 46-48 46 3 46 48-8 12-16 0-8 12-16 0-8 12-16 0-8 12-16 0-8 12-16 0-8 12-12 0Z" opacity=".9"/>
        <path d="M47 64q3-23 24-27m10-5q24 8 29 33" fill="none" stroke="#dcd9f5" strokeWidth="4" strokeLinecap="round"/>
        <ellipse cx="80" cy="69" rx="26" ry="6" fill="#dad0ee" opacity=".65"/><circle cx="72" cy="58" r="3" fill="#eee9f4"/><circle cx="90" cy="59" r="3" fill="#eee9f4"/>
      </>}
      {item.shape === 'snow-globe' && <>
        <circle cx="80" cy="67" r="47" fill={color} fillOpacity=".28" stroke="#91bdc7" strokeWidth="3"/>
        <path d="M43 94q37-17 74 0v9H43Z" fill="#e9ece0"/><path d="m53 90 19-37 19 37Z" fill="#689b8e"/><path d="m59 75 13-23 12 23Z" fill="#e6ecdc"/>
        <circle cx="96" cy="83" r="13" fill="#f1ecdc"/><circle cx="96" cy="66" r="9" fill="#f1ecdc"/><path d="M88 60h18m-15-2V49h10v10m-7 20h9" fill="none" stroke="#a47a60" strokeWidth="4"/><path d="m104 67 7 3-7 2" fill="#d8a46a"/>
        <g fill="#fffbed" stroke="none"><circle cx="55" cy="48" r="2.5"/><circle cx="83" cy="37" r="2"/><circle cx="107" cy="45" r="2.5"/><circle cx="52" cy="80" r="2"/><circle cx="114" cy="81" r="2"/></g>
        <path d="M47 107h66l6 19H41Z" fill="#b29a70"/><path d="M46 116h68" fill="none" stroke="#e3cb95" strokeWidth="4"/><path d="M45 60q3-17 16-25" fill="none" stroke="#fff" opacity=".7" strokeWidth="4" strokeLinecap="round"/>
      </>}
      {item.shape === 'castle' && <>
        <path d="M28 126V64h27v62m51 0V64h27v62M54 126V78h52v48"/><path d="m23 64 18-34 19 34Zm77 0 19-34 19 34Z" fill="#7e9dad"/>
        <path d="M64 79V43h32v36" fill="#e5cea0"/><path d="m59 43 21-30 21 30Z" fill="#7e9dad"/>
        <path d="M78 15V5l17 5-17 5m40 17V20l14 5-14 5" fill="#d5a669"/>
        <path d="M67 127v-20q0-17 13-17t13 17v20" fill="#8a765b"/><path d="M38 76h7v15h-7m71-15h7v15h-7M77 54h7v14h-7" fill="#647e88"/>
        <path d="M25 126h112M58 80h44" fill="none" stroke="#ecdaa7" strokeWidth="5"/>
      </>}
      {item.shape === 'airship' && <>
        <path d="m34 56-16-16 2 29 15 6m0 0L19 88l1-22m91-5 20-19-1 26m-19 0 20 18-1-21" fill="#9f8b62"/>
        <ellipse cx="78" cy="60" rx="57" ry="30"/><path d="M24 59h108M35 40q43-17 85 0M35 80q43 17 85 0" fill="none" stroke="#f2d69a" strokeWidth="3"/>
        <path d="M63 89v15m34-15v15" fill="none" stroke="#8e8063" strokeWidth="3"/><path d="M55 103h52l-9 17H64Z" fill="#98734f"/><path d="M66 107h30" fill="none" stroke="#e0c38e" strokeWidth="3"/>
        <path d="M52 35q-12 25 0 49m48-49q13 25 0 49" fill="none" stroke="#b99358" strokeWidth="2"/>
      </>}
      {item.shape === 'hourglass' && <>
        <path d="M45 25h70v10H45Zm0 93h70v10H45Z"/><path d="M51 36v81m58-81v81" fill="none" stroke="#a68a59" strokeWidth="6"/>
        <path d="M59 36h42q0 26-16 40 16 15 16 40H59q0-25 16-40-16-14-16-40Z" fill="#a9ced1" fillOpacity=".3" stroke="#99b7b8"/>
        <path d="M63 47h34q-4 18-17 26-13-8-17-26Zm-2 65q7-10 19-15 12 5 19 15Z" fill="#e7c978" stroke="none"/>
        <path d="M80 77v20" fill="none" stroke="#ebce85" strokeWidth="2"/><path d="M65 39q0 14 7 22" fill="none" stroke="#faf2d6" strokeWidth="3" strokeLinecap="round"/>
        <circle cx="51" cy="22" r="4" fill="#d9c285"/><circle cx="109" cy="22" r="4" fill="#d9c285"/>
      </>}
      {item.shape === 'mechanical-owl' && <>
        <path d="m47 52-4-29 26 15m44 14 4-29-26 15" fill="#8d805e"/><ellipse cx="80" cy="79" rx="37" ry="44"/>
        <path d="M47 75q-23 7-12 41l21-12m57-29q23 7 12 41l-21-12" fill="#a78853"/>
        <circle cx="64" cy="60" r="20" fill="#dcca95"/><circle cx="98" cy="60" r="20" fill="#dcca95"/><circle cx="64" cy="60" r="12" fill="#5d7775"/><circle cx="98" cy="60" r="12" fill="#5d7775"/>
        <circle cx="65" cy="60" r="5" fill="#252e2b"/><circle cx="97" cy="60" r="5" fill="#252e2b"/><circle cx="61" cy="56" r="3" fill="#e8edcf"/><circle cx="94" cy="56" r="3" fill="#e8edcf"/>
        <path d="m74 75 7 13 7-13Z" fill="#d8ba6c"/><circle cx="81" cy="101" r="12" fill="#827655"/><path d="M81 87v6m0 16v6m-14-14h6m16 0h6m-24-10 5 5m10 10 5 5m-20 0 5-5m10-10 5-5" fill="none" stroke="#d5bd83" strokeWidth="3"/>
        <path d="M61 122v8m-7 0h15m26-8v8m-7 0h15" fill="none" stroke="#8d7953" strokeWidth="4"/>
      </>}
      {item.shape === 'dragon' && <>
        <path d="M55 71 26 43l5 45 25 9m48-26 30-28-5 45-25 9" fill="#986d81"/><path d="m31 50 24 36-24 2m98-38-25 36 25 2" fill="none" stroke="#d8aa9a"/>
        <path d="M105 102q40-2 28 18-10 13-29 2" fill="none" stroke={color} strokeWidth="12" strokeLinecap="round"/>
        <ellipse cx="80" cy="93" rx="29" ry="33"/><ellipse cx="79" cy="99" rx="17" ry="24" fill="#d6b986"/>
        <path d="M59 43 53 24l20 11m27 8 7-19-20 11" fill="#e2cea4"/><path d="M52 46q27-26 55 0l-4 25q-23 18-47 0Z"/>
        <ellipse cx="67" cy="53" rx="6" ry="8" fill="#e6d692"/><ellipse cx="94" cy="53" rx="6" ry="8" fill="#e6d692"/><path d="M68 48v9m25-9v9" fill="none" strokeWidth="3"/>
        <path d="M71 68q9 5 18 0M63 124l-10 5h18m20-5 13 5H87" fill="none" stroke="#745a4b" strokeWidth="3"/><path d="m78 28 3-11 7 15" fill="#deac67"/>
      </>}
      {item.shape === 'phoenix-bird' && <>
        <path d="M72 81Q27 91 20 38l24 18-9-31 31 31m22 25q45 10 52-43l-24 18 9-31-31 31"/>
        <path d="M70 83q-29 18-15 48l21-24q-1 19 8 29l10-28 12 19q7-30-20-44" fill="#ce7660"/>
        <path d="M74 44q-9 11-7 29 0 24 14 24t15-24L89 48" fill="#edc577"/>
        <path d="M75 51q-11-24 7-31 14 1 12 17l14 8-18 6"/><path d="m78 22-8-13 15 7 8-10 1 19" fill="#d87852"/><circle cx="85" cy="33" r="2.5" fill="#343933"/>
        <path d="M30 47q8 24 33 25m-22-23q6 12 20 15m69-17q-8 24-33 25m22-23q-6 12-20 15M80 103l-13 23m20-23 6 18" fill="none" stroke="#f3cf83" strokeWidth="3" strokeLinecap="round"/>
        <path d="M72 124v5m15-5v5m-26 1h39" fill="none" stroke="#b59b69" strokeWidth="4"/>
      </>}
      {item.shape === 'moon-palace' && <>
        <path d="M107 17a54 54 0 1 0 28 82 48 48 0 0 1-28-82Z" fill="#dbc486" stroke="#ab9365"/>
        <path d="M49 112h73v10H49Z" fill="#b1a889"/><path d="M60 109V77h52v32" fill="#e7ddbd"/>
        <path d="M51 77q20-8 34-23 15 15 36 23Z"/><path d="M68 51V36h34v15" fill="#e7ddbd"/><path d="M60 38q16-7 25-18 9 11 25 18Z"/>
        <path d="M71 82v26m28-26v26m-14-25v25" fill="none" stroke="#a18b68" strokeWidth="4"/><path d="M71 48h28M59 110h55" fill="none" stroke="#c2a872" strokeWidth="4"/>
        <path d="m128 22 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" fill="#eddca8" stroke="none"/><circle cx="44" cy="31" r="2" fill="#d8c89a" stroke="none"/>
      </>}
      {item.shape === 'star-whale' && <>
        <path d="M45 118q35-5 70 0" fill="none" stroke="#bea577" strokeWidth="4"/><path d="M79 102v16" fill="none" stroke="#bea577" strokeWidth="5"/>
        <path d="M103 63q18-1 24-18l1-16 12 13 12 2-12 10q-7 19-24 32"/>
        <path d="M117 66q-8 39-57 36-35-1-39-25-3-25 27-31 38-10 69 20Z"/>
        <path d="M24 82q29 23 75 5-17 21-48 14-21-4-27-19Z" fill="#b8c9df"/>
        <path d="m65 83 25 27q10-18 5-28" fill="#647caf"/><circle cx="41" cy="68" r="4" fill="#293a58"/><circle cx="40" cy="67" r="1.5" fill="#ebead9"/>
        <path d="M26 79q7 5 15 2M64 45q-7-14 0-24m0 9-11-9m11 4 10-7" fill="none" stroke="#c4b777" strokeWidth="2.5" strokeLinecap="round"/>
        <g fill="#e9d49b" stroke="none"><path d="m78 51 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z"/><circle cx="100" cy="69" r="2"/><circle cx="60" cy="60" r="2"/><circle cx="87" cy="75" r="1.5"/></g>
      </>}
    </g>
  </svg>
}
