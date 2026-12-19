import { describe, expect, it } from 'vitest'
import { Engine, Workbook, parseWorkbook, type CellJSON, type CellScalar } from '../src'

/** A workbook with one sheet from "A1: value-or-=formula" pairs, calculated. */
function make(cells: Record<string, CellScalar | undefined>, extra?: Record<string, Record<string, CellScalar | undefined>>) {
  const sheet = (c: Record<string, CellScalar | undefined>) => {
    const out: Record<string, CellJSON> = {}
    for (const [k, v] of Object.entries(c)) {
      if (v === undefined) continue
      out[k] = typeof v === 'string' && v.startsWith('=') ? { f: v.slice(1) } : { v }
    }
    return out
  }
  const wb = parseWorkbook({
    version: 1,
    sheets: [{ name: 'S', cells: sheet(cells) }, ...Object.entries(extra ?? {}).map(([name, c]) => ({ name, cells: sheet(c) }))],
  })
  const engine = new Engine(wb, { now: () => new Date(2024, 2, 5, 14, 7, 9).getTime(), random: () => 0.5 })
  engine.rebuild()
  const s = wb.sheets[0]!
  const val = (ref: string) => {
    const m = /^([A-Z]+)([0-9]+)$/.exec(ref)!
    let col = 0
    for (const ch of m[1]!) col = col * 26 + ch.charCodeAt(0) - 64
    const c = s.get(Number(m[2]) - 1, col - 1)
    return c?.e ?? c?.v
  }
  return { wb, engine, s, val }
}

const calc = (formula: string, cells: Record<string, CellScalar | undefined> = {}) => make({ ...cells, Z99: '=' + formula }).val('Z99')

describe('operators', () => {
  it('arithmetic and precedence', () => {
    expect(calc('1+2*3')).toBe(7)
    expect(calc('(1+2)*3')).toBe(9)
    expect(calc('-2^2')).toBe(4)
    expect(calc('2^3^2')).toBe(64)
    expect(calc('10/4')).toBe(2.5)
    expect(calc('50%')).toBe(0.5)
    expect(calc('1/0')).toBe('#DIV/0!')
    expect(calc('0^0')).toBe('#NUM!')
    expect(calc('"3"+4')).toBe(7)
    expect(calc('"a"+1')).toBe('#VALUE!')
    expect(calc('TRUE+1')).toBe(2)
    expect(calc('A1+1')).toBe(1)
  })

  it('text and comparison', () => {
    expect(calc('"a"&"b"&1')).toBe('ab1')
    expect(calc('"a"="A"')).toBe(true)
    expect(calc('1<2')).toBe(true)
    expect(calc('"b">"a"')).toBe(true)
    expect(calc('"a">5')).toBe(true)
    expect(calc('A1=0')).toBe(true)
    expect(calc('A1=""')).toBe(true)
    expect(calc('1<>1')).toBe(false)
  })

  it('errors travel', () => {
    expect(calc('1+#N/A')).toBe('#N/A')
    expect(calc('SUM(1,#REF!)')).toBe('#REF!')
    expect(calc('A1+1', { A1: '=1/0' })).toBe('#DIV/0!')
  })
})

describe('recalculation', () => {
  it('follows chains and ranges', () => {
    const { engine, s, val } = make({ A1: 1, A2: 2, A3: '=A1+A2', A4: '=SUM(A1:A3)' })
    expect(val('A3')).toBe(3)
    expect(val('A4')).toBe(6)
    s.set(0, 0, { v: 10, s: 0 })
    const changed = engine.recalc([{ sheet: s, row: 0, col: 0 }])
    expect(val('A3')).toBe(12)
    expect(val('A4')).toBe(24)
    expect(changed.map((c) => c.row).sort()).toEqual([0, 2, 3])
  })

  it('reports only what changed', () => {
    const { engine, s } = make({ A1: 1, B1: '=A1*0' })
    s.set(0, 0, { v: 5, s: 0 })
    const changed = engine.recalc([{ sheet: s, row: 0, col: 0 }])
    expect(changed.map((c) => c.col)).toEqual([0])
  })

  it('orders a long chain without deep recursion', () => {
    const cells: Record<string, CellScalar> = { A1: 1 }
    for (let i = 2; i <= 20000; i++) cells['A' + i] = '=A' + (i - 1) + '+1'
    const { val } = make(cells)
    expect(val('A20000')).toBe(20000)
  })

  it('marks circular references', () => {
    const { val } = make({ A1: '=B1', B1: '=A1', C1: '=C1+1', D1: '=A1+1' })
    expect(val('A1')).toBe('#REF!')
    expect(val('B1')).toBe('#REF!')
    expect(val('C1')).toBe('#REF!')
    expect(val('D1')).toBe('#REF!')
  })

  it('follows references across sheets, with quoted names', () => {
    const { val } = make({ A1: "=Data!A1+'My Sheet'!B2" }, { Data: { A1: 5 }, 'My Sheet': { B2: 7 } })
    expect(val('A1')).toBe(12)
    expect(make({ A1: '=Nope!A1' }).val('A1')).toBe('#REF!')
  })

  it('removing a formula stops its dependencies', () => {
    const { engine, s, val } = make({ A1: 1, B1: '=A1+1' })
    s.set(0, 1, { v: 99, s: 0 })
    engine.recalc([{ sheet: s, row: 0, col: 1 }])
    s.set(0, 0, { v: 5, s: 0 })
    const changed = engine.recalc([{ sheet: s, row: 0, col: 0 }])
    expect(val('B1')).toBe(99)
    expect(changed).toHaveLength(1)
  })

  it('names', () => {
    const wb = parseWorkbook({ version: 1, names: [{ name: 'Rate', ref: 'S!$A$1' }, { name: 'Tax', ref: '0.2' }], sheets: [{ name: 'S', cells: { A1: { v: 100 }, B1: { f: 'Rate*(1+Tax)' }, C1: { f: 'Missing+1' } } }] })
    const e = new Engine(wb)
    e.rebuild()
    expect(wb.sheets[0]!.get(0, 1)!.v).toBe(120)
    expect(wb.sheets[0]!.get(0, 2)!.e).toBe('#NAME?')
    wb.sheets[0]!.set(0, 0, { v: 200, s: 0 })
    e.recalc([{ sheet: wb.sheets[0]!, row: 0, col: 0 }])
    expect(wb.sheets[0]!.get(0, 1)!.v).toBe(240)
  })

  it('volatile functions are calculated on every change', () => {
    const { engine, s, val } = make({ A1: 1, B1: '=RAND()' })
    expect(val('B1')).toBe(0.5)
    s.set(0, 0, { v: 2, s: 0 })
    expect(engine.recalc([{ sheet: s, row: 0, col: 0 }]).length).toBeGreaterThanOrEqual(1)
  })

  it('a formula that does not parse is #NAME?', () => {
    const wb = Workbook.empty()
    wb.sheets[0]!.set(0, 0, { f: '1+', s: 0 })
    const e = new Engine(wb)
    e.rebuild()
    expect(wb.sheets[0]!.get(0, 0)!.e).toBe('#NAME?')
    expect(e.syntaxError(wb.sheets[0]!, 0, 0)?.message).toMatch(/too early/)
  })
})

describe('math and statistics', () => {
  const data = { A1: 1, A2: 2, A3: 3, A4: 'x', A5: true, B1: 10, B2: 20, B3: 30, C1: 'a', C2: 'b', C3: 'a' }
  it('aggregates', () => {
    expect(calc('SUM(A1:A5)', data)).toBe(6)
    expect(calc('SUM(A1:A3,10)', data)).toBe(16)
    expect(calc('SUM("a")')).toBe('#VALUE!')
    expect(calc('SUM("2",TRUE)')).toBe(3)
    expect(calc('SUM(A:A)', data)).toBe(6)
    expect(calc('AVERAGE(A1:A3)', data)).toBe(2)
    expect(calc('AVERAGE(D1:D3)')).toBe('#DIV/0!')
    expect(calc('MAX(A1:A3,5)', data)).toBe(5)
    expect(calc('MIN(A1:A3)', data)).toBe(1)
    expect(calc('COUNT(A1:A5)', data)).toBe(3)
    expect(calc('COUNTA(A1:A5)', data)).toBe(5)
    expect(calc('COUNTBLANK(A1:A6)', data)).toBe(1)
    expect(calc('PRODUCT(A1:A3)', data)).toBe(6)
    expect(calc('MEDIAN(1,2,3,4)')).toBe(2.5)
    expect(calc('LARGE(B1:B3,2)', data)).toBe(20)
    expect(calc('SMALL(B1:B3,1)', data)).toBe(10)
    expect(calc('STDEV(2,4,4,4,5,5,7,9)')).toBeCloseTo(2.138, 3)
    expect(calc('STDEV.P(2,4,4,4,5,5,7,9)')).toBe(2)
    expect(calc('PERCENTILE(B1:B3,0.5)', data)).toBe(20)
    expect(calc('RANK(20,B1:B3)', data)).toBe(2)
    expect(calc('SUMPRODUCT(A1:A3,B1:B3)', data)).toBe(140)
    expect(calc('SUMPRODUCT((A1:A3>1)*(B1:B3))', data)).toBe(50)
    expect(calc('MODE(1,2,2,3)')).toBe(2)
  })

  it('conditional aggregates', () => {
    expect(calc('COUNTIF(C1:C3,"a")', data)).toBe(2)
    expect(calc('COUNTIF(B1:B3,">15")', data)).toBe(2)
    expect(calc('COUNTIF(B1:B3,20)', data)).toBe(1)
    expect(calc('COUNTIF(C1:C3,"<>a")', data)).toBe(1)
    expect(calc('COUNTIF(C1:C3,"*")', data)).toBe(3)
    expect(calc('SUMIF(C1:C3,"a",B1:B3)', data)).toBe(40)
    expect(calc('SUMIF(B1:B3,">=20")', data)).toBe(50)
    expect(calc('SUMIFS(B1:B3,C1:C3,"a",B1:B3,">10")', data)).toBe(30)
    expect(calc('AVERAGEIF(C1:C3,"a",B1:B3)', data)).toBe(20)
    expect(calc('COUNTIFS(C1:C3,"a",B1:B3,"<=10")', data)).toBe(1)
    expect(calc('MAXIFS(B1:B3,C1:C3,"a")', data)).toBe(30)
    expect(calc('MINIFS(B1:B3,C1:C3,"a")', data)).toBe(10)
  })

  it('rounding and arithmetic functions', () => {
    expect(calc('ROUND(2.5,0)')).toBe(3)
    expect(calc('ROUND(-2.5,0)')).toBe(-3)
    expect(calc('ROUND(1.005,2)')).toBe(1.01)
    expect(calc('ROUND(1234.5678,-2)')).toBe(1200)
    expect(calc('ROUNDUP(1.21,1)')).toBe(1.3)
    expect(calc('ROUNDDOWN(-1.29,1)')).toBe(-1.2)
    expect(calc('INT(-1.5)')).toBe(-2)
    expect(calc('TRUNC(-1.5)')).toBe(-1)
    expect(calc('MOD(-3,2)')).toBe(1)
    expect(calc('MOD(5,0)')).toBe('#DIV/0!')
    expect(calc('CEILING(2.1,0.5)')).toBe(2.5)
    expect(calc('FLOOR(2.9,0.5)')).toBe(2.5)
    expect(calc('POWER(2,10)')).toBe(1024)
    expect(calc('SQRT(16)')).toBe(4)
    expect(calc('SQRT(-1)')).toBe('#NUM!')
    expect(calc('ABS(-3)')).toBe(3)
    expect(calc('LN(1)')).toBe(0)
    expect(calc('LOG(100)')).toBe(2)
    expect(calc('LOG(8,2)')).toBeCloseTo(3)
    expect(calc('PI()')).toBeCloseTo(Math.PI)
    expect(calc('FACT(5)')).toBe(120)
    expect(calc('GCD(12,18)')).toBe(6)
    expect(calc('LCM(4,6)')).toBe(12)
    expect(calc('EVEN(3)')).toBe(4)
    expect(calc('ODD(2)')).toBe(3)
    expect(calc('SIGN(-4)')).toBe(-1)
    expect(calc('RANDBETWEEN(1,10)')).toBe(6)
    expect(calc('MROUND(10,3)')).toBe(9)
  })
})

describe('logic', () => {
  it('conditions', () => {
    expect(calc('IF(1>0,"y","n")')).toBe('y')
    expect(calc('IF(1<0,"y")')).toBe(false)
    expect(calc('IF(1>0,1,1/0)')).toBe(1)
    expect(calc('IFS(1>2,"a",2>1,"b")')).toBe('b')
    expect(calc('IFS(1>2,"a")')).toBe('#N/A')
    expect(calc('IFERROR(1/0,"oops")')).toBe('oops')
    expect(calc('IFERROR(5,"oops")')).toBe(5)
    expect(calc('IFNA(NA(),1)')).toBe(1)
    expect(calc('IFNA(1/0,1)')).toBe('#DIV/0!')
    expect(calc('AND(TRUE,1,A1:A2)', { A1: true, A2: 1 })).toBe(true)
    expect(calc('OR(FALSE,0)')).toBe(false)
    expect(calc('NOT(TRUE)')).toBe(false)
    expect(calc('XOR(TRUE,TRUE,TRUE)')).toBe(true)
    expect(calc('SWITCH(2,1,"a",2,"b","z")')).toBe('b')
    expect(calc('SWITCH(9,1,"a","z")')).toBe('z')
    expect(calc('CHOOSE(2,"a","b","c")')).toBe('b')
    expect(calc('CHOOSE(4,"a","b","c")')).toBe('#NUM!')
  })

  it('type tests', () => {
    expect(calc('ISNUMBER(A1)', { A1: 1 })).toBe(true)
    expect(calc('ISNUMBER(A1)', { A1: '1' })).toBe(false)
    expect(calc('ISTEXT(A1)', { A1: 'x' })).toBe(true)
    expect(calc('ISBLANK(A1)')).toBe(true)
    expect(calc('ISERROR(1/0)')).toBe(true)
    expect(calc('ISNA(NA())')).toBe(true)
    expect(calc('ISEVEN(4)')).toBe(true)
    expect(calc('ISODD(4)')).toBe(false)
  })
})

describe('text', () => {
  it('slices and joins', () => {
    expect(calc('LEFT("abcdef",2)')).toBe('ab')
    expect(calc('RIGHT("abcdef",2)')).toBe('ef')
    expect(calc('RIGHT("abc",0)')).toBe('')
    expect(calc('MID("abcdef",2,3)')).toBe('bcd')
    expect(calc('LEN("héllo")')).toBe(5)
    expect(calc('UPPER("ab")&LOWER("CD")')).toBe('ABcd')
    expect(calc('PROPER("hello wORLD")')).toBe('Hello World')
    expect(calc('TRIM("  a   b  ")')).toBe('a b')
    expect(calc('SUBSTITUTE("a-b-c","-","+")')).toBe('a+b+c')
    expect(calc('SUBSTITUTE("a-b-c","-","+",2)')).toBe('a-b+c')
    expect(calc('REPLACE("abcdef",2,3,"X")')).toBe('aXef')
    expect(calc('FIND("c","abcabc")')).toBe(3)
    expect(calc('FIND("c","abcabc",4)')).toBe(6)
    expect(calc('FIND("C","abc")')).toBe('#VALUE!')
    expect(calc('SEARCH("C","abc")')).toBe(3)
    expect(calc('SEARCH("b*d","abcd")')).toBe(2)
    expect(calc('REPT("ab",3)')).toBe('ababab')
    expect(calc('CONCAT("a",1,TRUE)')).toBe('a1TRUE')
    expect(calc('CONCATENATE("a","b")')).toBe('ab')
    expect(calc('TEXTJOIN(", ",TRUE,"a","","b")')).toBe('a, b')
    expect(calc('TEXTJOIN("-",FALSE,A1:A3)', { A1: 'x', A2: 'y', A3: 'z' })).toBe('x-y-z')
    expect(calc('EXACT("a","A")')).toBe(false)
    expect(calc('CHAR(65)')).toBe('A')
    expect(calc('CODE("A")')).toBe(65)
    expect(calc('T("x")')).toBe('x')
    expect(calc('N(TRUE)')).toBe(1)
  })

  it('numbers and text', () => {
    expect(calc('VALUE("12.5")')).toBe(12.5)
    expect(calc('VALUE("50%")')).toBe(0.5)
    expect(calc('VALUE("abc")')).toBe('#VALUE!')
    expect(calc('NUMBERVALUE("1.234,5",",",".")')).toBe(1234.5)
    expect(calc('TEXT(1234.567,"#,##0.00")')).toBe('1,234.57')
    expect(calc('TEXT(0.256,"0%")')).toBe('26%')
    expect(calc('TEXT(DATE(2024,3,5),"yyyy-mm-dd")')).toBe('2024-03-05')
    expect(calc('"Total: "&TEXT(5,"0.00")')).toBe('Total: 5.00')
  })
})

describe('lookup', () => {
  const t = { A1: 'a', B1: 1, A2: 'b', B2: 2, A3: 'c', B3: 3, D1: 10, D2: 20, D3: 30 }
  it('finds things', () => {
    expect(calc('VLOOKUP("b",A1:B3,2,FALSE)', t)).toBe(2)
    expect(calc('VLOOKUP("z",A1:B3,2,FALSE)', t)).toBe('#N/A')
    expect(calc('VLOOKUP("b",A1:B3,3,FALSE)', t)).toBe('#REF!')
    expect(calc('VLOOKUP(25,D1:D3,1)', t)).toBe(20)
    expect(calc('VLOOKUP("B",A1:B3,2,0)', t)).toBe(2)
    expect(calc('HLOOKUP("b",A1:B3,1,FALSE)', { A1: 'a', B1: 'b' })).toBe('b')
    expect(calc('MATCH("c",A1:A3,0)', t)).toBe(3)
    expect(calc('MATCH(25,D1:D3,1)', t)).toBe(2)
    expect(calc('MATCH(25,D1:D3,0)', t)).toBe('#N/A')
    expect(calc('INDEX(A1:B3,2,2)', t)).toBe(2)
    expect(calc('INDEX(A1:B3,3,1)', t)).toBe('c')
    expect(calc('SUM(INDEX(A1:B3,0,2))', t)).toBe(6)
    expect(calc('INDEX(D1:D3,2)', t)).toBe(20)
    expect(calc('INDEX(A1:B3,9,1)', t)).toBe('#REF!')
    expect(calc('XLOOKUP("b",A1:A3,B1:B3)', t)).toBe(2)
    expect(calc('XLOOKUP("z",A1:A3,B1:B3,"none")', t)).toBe('none')
    expect(calc('XLOOKUP(25,D1:D3,A1:A3,"x",-1)', t)).toBe('b')
    expect(calc('XLOOKUP(25,D1:D3,A1:A3,"x",1)', t)).toBe('c')
    expect(calc('XMATCH("b",A1:A3)', t)).toBe(2)
    expect(calc('LOOKUP(25,D1:D3,A1:A3)', t)).toBe('b')
    expect(calc('INDEX(A1:B3,MATCH("c",A1:A3,0),2)', t)).toBe(3)
  })

  it('positions and references', () => {
    expect(calc('ROW()')).toBe(99)
    expect(calc('COLUMN()')).toBe(26)
    expect(calc('ROW(B5)')).toBe(5)
    expect(calc('COLUMN(C1)')).toBe(3)
    expect(calc('ROWS(A1:A10)')).toBe(10)
    expect(calc('COLUMNS(A1:C1)')).toBe(3)
    expect(calc('OFFSET(A1,1,1)', t)).toBe(2)
    expect(calc('SUM(OFFSET(A1,0,1,3,1))', t)).toBe(6)
    expect(calc('INDIRECT("B2")', t)).toBe(2)
    expect(calc('INDIRECT("A"&2)', t)).toBe('b')
    expect(calc('INDIRECT("nonsense")', t)).toBe('#REF!')
    expect(calc('ADDRESS(2,3)')).toBe('$C$2')
    expect(calc('ADDRESS(2,3,4)')).toBe('C2')
    expect(calc('ADDRESS(1,1,1,TRUE,"My Sheet")')).toBe("'My Sheet'!$A$1")
    expect(calc('SUM(TRANSPOSE(D1:D3))', t)).toBe(60)
  })
})

describe('dates', () => {
  it('builds and splits dates', () => {
    expect(calc('DATE(2024,3,5)')).toBe(45356)
    expect(calc('DATE(2024,14,1)')).toBe(calc('DATE(2025,2,1)'))
    expect(calc('DATE(2024,3,0)')).toBe(calc('DATE(2024,2,29)'))
    expect(calc('YEAR(DATE(2024,3,5))')).toBe(2024)
    expect(calc('MONTH(DATE(2024,3,5))')).toBe(3)
    expect(calc('DAY(DATE(2024,3,5))')).toBe(5)
    expect(calc('HOUR(TIME(14,30,15))')).toBe(14)
    expect(calc('MINUTE(TIME(14,30,15))')).toBe(30)
    expect(calc('SECOND(TIME(14,30,15))')).toBe(15)
    expect(calc('WEEKDAY(DATE(2024,3,5))')).toBe(3)
    expect(calc('WEEKDAY(DATE(2024,3,5),2)')).toBe(2)
    expect(calc('TODAY()')).toBe(45356)
    expect(calc('NOW()')).toBeCloseTo(45356.5883, 3)
  })

  it('moves dates around', () => {
    expect(calc('EDATE(DATE(2024,1,31),1)')).toBe(calc('DATE(2024,2,29)'))
    expect(calc('EOMONTH(DATE(2024,2,10),0)')).toBe(calc('DATE(2024,2,29)'))
    expect(calc('EOMONTH(DATE(2024,2,10),-1)')).toBe(calc('DATE(2024,1,31)'))
    expect(calc('DAYS(DATE(2024,3,5),DATE(2024,3,1))')).toBe(4)
    expect(calc('DATEDIF(DATE(2020,1,15),DATE(2024,3,5),"Y")')).toBe(4)
    expect(calc('DATEDIF(DATE(2020,1,15),DATE(2024,3,5),"M")')).toBe(49)
    expect(calc('DATEDIF(DATE(2020,1,15),DATE(2024,3,5),"D")')).toBe(1511)
    expect(calc('DATEDIF(DATE(2020,1,15),DATE(2024,3,5),"YM")')).toBe(1)
    expect(calc('DATEDIF(DATE(2020,1,15),DATE(2024,3,5),"MD")')).toBe(19)
    expect(calc('NETWORKDAYS(DATE(2024,3,4),DATE(2024,3,10))')).toBe(5)
    expect(calc('WORKDAY(DATE(2024,3,8),1)')).toBe(calc('DATE(2024,3,11)'))
    expect(calc('DATEVALUE("2024-03-05")')).toBe(45356)
    expect(calc('TIMEVALUE("12:00")')).toBe(0.5)
    expect(calc('WEEKNUM(DATE(2024,3,5))')).toBe(10)
  })
})

describe('financial', () => {
  it('annuities', () => {
    expect(calc('PMT(0.05/12,60,-20000)')).toBeCloseTo(377.42, 2)
    expect(calc('FV(0.06/12,120,-100)')).toBeCloseTo(16387.93, 2)
    expect(calc('PV(0.08/12,240,500)')).toBeCloseTo(-59777.15, 2)
    expect(calc('NPER(0.01,-100,1000)')).toBeCloseTo(10.59, 2)
    expect(calc('NPV(0.1,100,200,300)')).toBeCloseTo(481.59, 2)
    expect(calc('IRR(A1:A4)', { A1: -100, A2: 50, A3: 60, A4: 70 })).toBeCloseTo(0.3387, 3)
    expect(calc('PMT(0,10,-1000)')).toBe(100)
  })
})

describe('arrays', () => {
  it('broadcast and literals', () => {
    expect(calc('SUM({1,2;3,4})')).toBe(10)
    expect(calc('SUMPRODUCT({1,2,3}*{4,5,6})')).toBe(32)
    expect(calc('SUMPRODUCT(--(A1:A3>1))', { A1: 1, A2: 2, A3: 3 })).toBe(2)
    expect(calc('SUM(A1:A3*2)', { A1: 1, A2: 2, A3: 3 })).toBe(12)
    expect(calc('A1:A3', { A1: 7, A2: 8, A3: 9 })).toBe('#VALUE!')
    expect(calc('INDEX({10,20,30},2)')).toBe(20)
  })
})
