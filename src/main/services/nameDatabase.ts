export const FIRST_NAMES = [
  'James','John','Robert','Michael','William','David','Joseph','Charles','Thomas','Christopher',
  'Daniel','Matthew','Anthony','Mark','Donald','Steven','Paul','Andrew','Kenneth','George',
  'Joshua','Kevin','Brian','Timothy','Ronald','Edward','Jason','Jeffrey','Ryan','Gary',
  'Jacob','Nicholas','Eric','Jonathan','Stephen','Larry','Justin','Scott','Brandon','Frank',
  'Raymond','Gregory','Samuel','Patrick','Benjamin','Jack','Dennis','Tyler','Aaron','Albert',
  'Jesse','Henry','Adam','Douglas','Nathan','Peter','Kyle','Harold','Carl','Jeremy',
  'Keith','Roger','Gerald','Arthur','Terry','Lawrence','Sean','Christian','Ethan','Austin',
  'Vincent','Ernest','Howard','Todd','Fred','Philip','Bobby','Leonard','Russell','Dylan',
  'Patricia','Linda','Barbara','Susan','Jessica','Sarah','Karen','Lisa','Nancy','Betty',
  'Margaret','Sandra','Ashley','Dorothy','Kimberly','Emily','Donna','Michelle','Carol','Amanda',
  'Melissa','Deborah','Stephanie','Rebecca','Sharon','Laura','Cynthia','Kathleen','Amy','Angela',
  'Anna','Brenda','Pamela','Emma','Elizabeth','Virginia','Maria','Kristin','Cheryl','Janet',
  'Catherine','Frances','Christine','Samantha','Rachel','Carolyn','Alice','Julia','Grace','Kelly',
  'Christina','Victoria','Lauren','Helen','Diane','Hannah','Amber','Ruth','Teresa','Katherine',
  'Claire','Natalie','Diana','Julie','Heather','Jacqueline','Alexis','Morgan','Brittany','Andrea'
]

export const LAST_NAMES = [
  'Smith','Johnson','Williams','Brown','Jones','Garcia','Miller','Davis','Rodriguez','Martinez',
  'Hernandez','Lopez','Gonzalez','Wilson','Anderson','Thomas','Taylor','Moore','Jackson','Martin',
  'Lee','Perez','Thompson','White','Harris','Sanchez','Clark','Ramirez','Lewis','Robinson',
  'Walker','Young','Allen','King','Wright','Scott','Torres','Nguyen','Hill','Flores',
  'Green','Adams','Nelson','Baker','Hall','Rivera','Campbell','Mitchell','Carter','Roberts',
  'Turner','Phillips','Evans','Collins','Stewart','Morris','Murphy','Reed','Cook','Morgan',
  'Bell','Bailey','Cooper','Richardson','Cox','Howard','Ward','Peterson','Gray','Watson',
  'Brooks','Kelly','Sanders','Price','Bennett','Wood','Barnes','Ross','Henderson','Coleman',
  'Jenkins','Perry','Powell','Long','Patterson','Hughes','Washington','Butler','Simmons','Foster',
  'Bryant','Alexander','Russell','Griffin','Diaz','Hayes','Myers','Ford','Hamilton','Graham',
  'Sullivan','Wallace','Woods','Cole','West','Jordan','Owens','Reynolds','Fisher','Ellis',
  'Harrison','Gibson','Mcdonald','Cruz','Marshall','Ortiz','Gomez','Murray','Freeman','Wells',
  'Webb','Simpson','Stevens','Tucker','Porter','Hunter','Hicks','Crawford','Boyd','Mason',
  'Morales','Kennedy','Warren','Dixon','Ramos','Reyes','Burns','Gordon','Shaw','Holmes',
  'Rice','Robertson','Hunt','Black','Daniels','Palmer','Mills','Nichols','Grant','Knight',
  'Ferguson','Rose','Stone','Hawkins','Dunn','Perkins','Hudson','Spencer','Gardner','Stephens',
  'Payne','Pierce','Berry','Matthews','Arnold','Wagner','Willis','Ray','Watkins','Olson',
  'Carroll','Duncan','Snyder','Hart','Cunningham','Bradley','Lane','Andrews','Ruiz','Harper',
  'Fox','Riley','Armstrong','Carpenter','Weaver','Greene','Pierce','Holt','Chambers','Larson',
  'Ingram','Bowers','Floyd','Cannon','Barker','Garrett','Bates','Vega','Moran','Herrera'
]

export function randomClientName(): { first: string; last: string } {
  const first = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)]
  const last = LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)]
  return { first, last }
}
