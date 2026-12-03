// Keep geometry and placement rules together so every view uses the same sizes.
const backBands = [
  {y:3.2,height:1.18,widths:[1.5,2,1.4,2.3,1.4,2.2,1.6,2.48],splits:{1:.36,2:.65,5:.32,6:.5}},
  {y:1.38,height:1.82,widths:[1.9,1.2,2.5,1.05,2.65,1.15,2.18,2.25],splits:{1:.46,3:.62,5:.35,6:.58}},
  {y:0,height:1.38,widths:[1.65,2.3,1.1,2.2,2.05,1.15,2.48,1.95],splits:{0:.4,2:.58,4:.33,5:.52}},
]
const sideBands = [
  [{y:3.2,height:1.18,widths:[3.9,2.3]},{y:1.38,height:1.82,widths:[2.4,1.3,2.5]},{y:0,height:1.38,widths:[6.2]}],
  [{y:3.2,height:1.18,widths:[2,4.2]},{y:1.38,height:1.82,widths:[6.2]},{y:0,height:1.38,widths:[2.3,1.4,2.5]}],
]
const slots = []
function add(cabinet, x, y, width, height) {
  const area = width * height
  const quality = area >= 4.5 ? 'red' : area >= 2.8 ? 'gold' : area >= 1.7 ? 'blue' : area >= 1 ? 'green' : 'white'
  slots.push(Object.freeze({id:slots.length,cabinet,x,y,width,height,quality}))
}
function band(cabinet, {y,height,widths,splits = {}}, left) {
  widths.forEach((width,col) => {
    const x = left + width / 2, split = splits[col]
    if (split) {
      add(cabinet,x,y+height*split,width,height*(1-split))
      add(cabinet,x,y,width,height*split)
    } else add(cabinet,x,y,width,height)
    left += width
  })
}
backBands.forEach(row => band('back',row,-7.44))
sideBands.forEach((rows,side) => rows.forEach(row => band(side === 0 ? 'left' : 'right',row,-3.1)))
export const COLLECTION_SLOTS = Object.freeze(slots)
export function slotQuality(slot, season) {
  return season >= 2 ? COLLECTION_SLOTS[slot]?.quality || null : null
}
export function canPlaceCollectible(slot, item, season) {
  return Number.isInteger(slot) && !!COLLECTION_SLOTS[slot] && !!item && (season < 2 || item.quality === slotQuality(slot,season))
}
