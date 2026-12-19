import type { FnTable } from '../fn'
import { dateFunctions } from './datetime'
import { financialFunctions } from './financial'
import { infoFunctions } from './info'
import { logicFunctions } from './logic'
import { lookupFunctions } from './lookup'
import { mathFunctions } from './math'
import { textFunctions } from './text'

export const FUNCTIONS: FnTable = {
  ...mathFunctions,
  ...logicFunctions,
  ...textFunctions,
  ...lookupFunctions,
  ...dateFunctions,
  ...infoFunctions,
  ...financialFunctions,
}

/** The names of the functions the engine knows, sorted; a formula bar can offer them. */
export const FUNCTION_NAMES: readonly string[] = Object.keys(FUNCTIONS).sort()
