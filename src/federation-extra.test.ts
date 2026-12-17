import { describe, test, expect } from 'bun:test';
import 'reflect-metadata';
import { graphql, GraphQLObjectType, GraphQLString } from 'graphql';
import { Resolver, Query } from '@galaxy-stack/orbit-graphql';
import { Key, External, ResolveReference } from './index';
import { FederationSchemaBuilder, GraphQLAny } from './schema/federation-schema-builder';

@Key('upc')
class Product {}

@Resolver()
class ExtraResolver {
  @Query(() => String)
  ping(): string { return 'pong'; }
}

describe('FederationSchemaBuilder extra paths', () => {
  function buildSubgraph() {
    const builder = new FederationSchemaBuilder();
    builder.addResolver(new ExtraResolver());
    builder.registerEntity(Product, new GraphQLObjectType({
      name: 'Product',
      fields: {
        upc: { type: GraphQLString },
        name: { type: GraphQLString },
      },
    }));
    builder.registerReferenceResolver('Product', async (rep: any) => ({
      upc: rep.upc,
      name: `P-${rep.upc}`,
    }));
    return builder.buildSubgraphSchema({ resolvers: [] });
  }

  test('_Any scalar parses JSON strings, inline objects and literals', () => {
    expect(GraphQLAny.parseValue('{"a":1}')).toEqual({ a: 1 });
    expect(GraphQLAny.parseValue('not-json')).toBe('not-json');
    expect(GraphQLAny.parseValue({ inline: true })).toEqual({ inline: true });
    expect(GraphQLAny.serialize({ x: 1 })).toEqual({ x: 1 });
    expect(GraphQLAny.parseLiteral({ kind: 'StringValue', value: '{"upc":"1"}' } as any)).toEqual({ upc: '1' });
    expect(GraphQLAny.parseLiteral({ kind: 'ObjectValue', fields: [{ name: { value: 'upc' }, value: { kind: 'StringValue', value: '2' } }] } as any)).toEqual({ upc: '2' });
    expect(GraphQLAny.parseLiteral({ kind: 'ObjectValue', fields: [
      { name: { value: 'upc' }, value: { kind: 'StringValue', value: '3' } },
      { name: { value: 'count' }, value: { kind: 'IntValue', value: '7' } },
      { name: { value: 'nested' }, value: { kind: 'ListValue', values: [{ kind: 'BooleanValue', value: true }, { kind: 'FloatValue', value: '1.5' }, { kind: 'NullValue' }, { kind: 'EnumValue', value: 'X' }] } },
    ] } as any)).toEqual({ upc: '3', count: 7, nested: [true, 1.5, null, 'X'] });
    expect(GraphQLAny.parseLiteral(null as any)).toBeNull();
  });

  test('_entities accepts inline objects as representations as well as JSON strings', async () => {
    const schema = buildSubgraph();
    const source = `{
      _entities(representations: [
        { __typename: "Product", upc: "1" }
        "{ \\"__typename\\": \\"Product\\", \\"upc\\": \\"2\\" }"
        "{ not-json"
      ]) { ... on Product { upc name } }
    }`;
    const result = await graphql({ schema, source });
    expect(result.errors).toBeUndefined();
    const entities = (result.data as any)._entities;
    expect(entities[0]).toMatchObject({ upc: '1', name: 'P-1' });
    expect(entities[1]).toMatchObject({ upc: '2', name: 'P-2' });
    expect(entities[2]).toBeNull();
  });

  test('resolvers passed to buildSubgraphSchema are added and generateFederatedSDL is public', async () => {
    const builder = new FederationSchemaBuilder();
    class InlineResolver {
      @Query(() => String)
      inline(): string { return 'inline'; }
    }
    const schema = builder.buildSubgraphSchema({ resolvers: [InlineResolver as any] });
    const res = await graphql({ schema, source: '{ inline }' });
    expect(res.data?.inline).toBe('inline');
    const sdl = builder.generateFederatedSDL(schema);
    expect(sdl).toContain('extend schema');
    expect(sdl).toContain('type Query');
  });

  test('SDl includes @key entity directive metadata and reference resolver decorators', () => {
    @Key('upc')
    class Entity {
      @External()
      upc!: string;
    }
    const builder = new FederationSchemaBuilder();
    expect(builder.getEntityDirectives(Entity)).toContain('@key(fields: "upc")');
    expect(builder.getFieldDirectives(Entity, 'upc')).toContain('@external');

    class RefResolver {
      @ResolveReference()
      resolve(rep: any) { return rep; }
    }
    expect(Reflect.getMetadata('federation:resolveReference', RefResolver)).toEqual({ methodName: 'resolve' });
  });
});