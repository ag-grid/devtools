import {
  migrateOptionalValue,
  migrateProperty,
  transformObjectListValue,
  transformObjectProperties,
  transformOptionalValue,
  transformPropertyValue,
  type CodemodObjectPropertyReplacement,
} from '../../plugins/transform-grid-options/transform-grid-options';

export const replacements: Array<CodemodObjectPropertyReplacement> = transformObjectProperties({
  columnDefs: transformPropertyValue(
    transformOptionalValue(
      transformObjectListValue(
        transformObjectProperties({
          rowGroupingHierarchy: migrateProperty('groupHierarchy', migrateOptionalValue()),
        }),
      ),
    ),
  ),
});
