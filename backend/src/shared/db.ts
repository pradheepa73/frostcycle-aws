import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { config } from './config';

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

export type Item = Record<string, any>;

export const groupKey = (g: string) => `GROUP#${g}`;

export async function getItem(g: string, sk: string): Promise<Item | undefined> {
  const r = await client.send(
    new GetCommand({ TableName: config.tableName, Key: { pk: groupKey(g), sk }, ConsistentRead: true }),
  );
  return r.Item;
}

/** Queries one group partition (always scoped to GROUP#<id>; the table is never scanned). */
export async function queryPrefix(g: string, prefix: string): Promise<Item[]> {
  const items: Item[] = [];
  let startKey: Record<string, any> | undefined;
  do {
    const r = await client.send(
      new QueryCommand({
        TableName: config.tableName,
        KeyConditionExpression: 'pk = :pk AND begins_with(sk, :p)',
        ExpressionAttributeValues: { ':pk': groupKey(g), ':p': prefix },
        ConsistentRead: true,
        ExclusiveStartKey: startKey,
      }),
    );
    items.push(...(r.Items ?? []));
    startKey = r.LastEvaluatedKey;
  } while (startKey);
  return items;
}

export async function queryAll(g: string): Promise<Item[]> {
  return queryPrefix(g, '');
}

function isConditionFailure(e: unknown): boolean {
  const name = (e as { name?: string })?.name;
  return name === 'ConditionalCheckFailedException' || name === 'TransactionCanceledException';
}

/** Write-once put. Returns false if the item already exists. */
export async function putOnce(item: Item): Promise<boolean> {
  try {
    await client.send(
      new PutCommand({
        TableName: config.tableName,
        Item: item,
        ConditionExpression: 'attribute_not_exists(pk)',
      }),
    );
    return true;
  } catch (e) {
    if (isConditionFailure(e)) return false;
    throw e;
  }
}

export async function deleteItem(g: string, sk: string): Promise<void> {
  await client.send(new DeleteCommand({ TableName: config.tableName, Key: { pk: groupKey(g), sk } }));
}

/** Runs a transaction. Returns false if any condition failed. */
export async function transact(items: NonNullable<TransactWriteCommandInput['TransactItems']>): Promise<boolean> {
  try {
    await client.send(new TransactWriteCommand({ TransactItems: items }));
    return true;
  } catch (e) {
    if (isConditionFailure(e)) return false;
    throw e;
  }
}

export const table = () => config.tableName;
