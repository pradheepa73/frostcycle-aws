import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as apigw from 'aws-cdk-lib/aws-apigateway';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';

export class FrostCycleStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const ctx = (k: string, d: string) => String(this.node.tryGetContext(k) ?? d);
    const retain = ctx('retain', 'false') === 'true';
    const removal = retain ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY;
    const enableWaf = ctx('enableWaf', 'true') === 'true';
    const enableMonitoring = ctx('enableMonitoring', 'true') === 'true';
    const selfSignUp = ctx('selfSignUp', 'true') === 'true';
    const originSecret = this.node.tryGetContext('originSecret') as string | undefined;
    if (!originSecret || originSecret.length < 24) {
      throw new Error('Pass a random secret of at least 24 characters: cdk deploy -c originSecret=$(openssl rand -hex 24) (scripts/deploy.sh does this for you)');
    }

    // ------------------------------------------------------------------ identity
    const userPool = new cognito.UserPool(this, 'Users', {
      selfSignUpEnabled: selfSignUp,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: false } },
      passwordPolicy: { minLength: 12, requireLowercase: true, requireUppercase: true, requireDigits: true, requireSymbols: true },
      mfa: cognito.Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: removal,
    });
    const userClient = userPool.addClient('Web', {
      generateSecret: false,
      authFlows: { userSrp: true },
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(1),
    });

    // ------------------------------------------------------------------ data
    const table = new dynamodb.Table(this, 'Table', {
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      timeToLiveAttribute: 'ttl',
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      deletionProtection: retain,
      removalPolicy: removal,
    });

    // HMAC key used only to blind Cognito identities into blindId.
    const blindKey = new kms.Key(this, 'BlindKey', {
      description: 'FrostCycle blindId HMAC key (GenerateMac only from the authorizer role)',
      keySpec: kms.KeySpec.HMAC_256,
      keyUsage: kms.KeyUsage.GENERATE_VERIFY_MAC,
      pendingWindow: cdk.Duration.days(7),
      removalPolicy: removal,
    });

    // ------------------------------------------------------------------ lambdas
    const common = {
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      bundling: { minify: true, sourceMap: false, target: 'node24', externalModules: ['@aws-sdk/*'] },
      tracing: lambda.Tracing.ACTIVE,
    };
    const logGroup = (name: string) =>
      new logs.LogGroup(this, name, { retention: logs.RetentionDays.ONE_WEEK, removalPolicy: cdk.RemovalPolicy.DESTROY });

    const authorizerFn = new NodejsFunction(this, 'Authorizer', {
      ...common,
      entry: path.join(__dirname, '../src/authorizer/index.ts'),
      memorySize: 256,
      timeout: cdk.Duration.seconds(5),
      logGroup: logGroup('AuthorizerLogs'),
      environment: {
        USER_POOL_ID: userPool.userPoolId,
        USER_POOL_CLIENT_ID: userClient.userPoolClientId,
        BLIND_KEY_ID: blindKey.keyId,
      },
    });
    blindKey.grant(authorizerFn, 'kms:GenerateMac'); // the ONLY role with this permission

    const apiFn = new NodejsFunction(this, 'Api', {
      ...common,
      entry: path.join(__dirname, '../src/api/index.ts'),
      memorySize: 512,
      timeout: cdk.Duration.seconds(20),
      logGroup: logGroup('ApiLogs'),
      environment: {
        TABLE_NAME: table.tableName,
        TSA_URL: ctx('tsaUrl', 'http://timestamp.digicert.com'),
        DRAND_CHAIN_HASH: ctx('drandChainHash', '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971'),
        DRAND_GENESIS: ctx('drandGenesis', '1692803367'),
        DRAND_PERIOD: ctx('drandPeriod', '3'),
        RETAIN_DAYS: '30',
      },
    });
    table.grantReadWriteData(apiFn);
    // The API role can never scan the table and holds no KMS permissions.
    apiFn.addToRolePolicy(new iam.PolicyStatement({ effect: iam.Effect.DENY, actions: ['dynamodb:Scan'], resources: [table.tableArn, `${table.tableArn}/index/*`] }));
    apiFn.addToRolePolicy(new iam.PolicyStatement({ effect: iam.Effect.DENY, actions: ['kms:GenerateMac', 'kms:VerifyMac'], resources: ['*'] }));

    // Key policy: deny GenerateMac to every principal except the authorizer role.
    blindKey.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'OnlyAuthorizerMayGenerateMac',
        effect: iam.Effect.DENY,
        principals: [new iam.AnyPrincipal()],
        actions: ['kms:GenerateMac'],
        resources: ['*'],
        conditions: { StringNotEquals: { 'aws:PrincipalArn': authorizerFn.role!.roleArn } },
      }),
    );

    // ------------------------------------------------------------------ API
    const accessLogs = logGroup('ApiAccessLogs');
    const api = new apigw.RestApi(this, 'RestApi', {
      restApiName: 'frostcycle',
      description: 'FrostCycle API (reachable only through CloudFront)',
      endpointTypes: [apigw.EndpointType.REGIONAL],
      deployOptions: {
        stageName: 'prod',
        throttlingRateLimit: 100,
        throttlingBurstLimit: 200,
        tracingEnabled: true,
        accessLogDestination: new apigw.LogGroupLogDestination(accessLogs),
        accessLogFormat: apigw.AccessLogFormat.jsonWithStandardFields(),
      },
    });
    const authorizer = new apigw.RequestAuthorizer(this, 'BlindAuthorizer', {
      handler: authorizerFn,
      identitySources: [apigw.IdentitySource.header('Authorization')],
      resultsCacheTtl: cdk.Duration.seconds(0), // blindId depends on the group, so never cache
    });
    const integration = new apigw.LambdaIntegration(apiFn);
    const opts: apigw.MethodOptions = { authorizer, authorizationType: apigw.AuthorizationType.CUSTOM };

    const groups = api.root.addResource('api').addResource('groups');
    const g = groups.addResource('{g}');
    g.addMethod('PUT', integration, opts);
    g.addMethod('GET', integration, opts);
    g.addResource('join').addMethod('POST', integration, opts);
    g.addResource('lock-open').addMethod('POST', integration, opts);
    g.addResource('bundle').addMethod('GET', integration, opts);
    const bans = g.addResource('bans');
    bans.addMethod('POST', integration, opts);
    bans.addResource('{minP}').addResource('{maxP}').addMethod('DELETE', integration, opts);
    const version = g.addResource('versions').addResource('{v}');
    for (const name of ['lock-sig', 'stamp', 'beacon', 'ringsig']) version.addResource(name).addMethod('POST', integration, opts);
    version.addResource('envelopes').addResource('{receiverP}').addMethod('PUT', integration, opts);

    // Plain 4XX/5XX gateway responses still carry no-store.
    for (const [id, type] of [['Gw4xx', apigw.ResponseType.DEFAULT_4XX], ['Gw5xx', apigw.ResponseType.DEFAULT_5XX]] as const) {
      api.addGatewayResponse(id, { type, responseHeaders: { 'Cache-Control': "'no-store'", 'X-Content-Type-Options': "'nosniff'" } });
    }

    // ------------------------------------------------------------------ WAF (regional, on the API)
    if (enableWaf) {
      const vis = (name: string): wafv2.CfnWebACL.VisibilityConfigProperty => ({ cloudWatchMetricsEnabled: true, sampledRequestsEnabled: true, metricName: name });
      const acl = new wafv2.CfnWebACL(this, 'ApiAcl', {
        scope: 'REGIONAL',
        defaultAction: { allow: {} },
        visibilityConfig: vis('frostcycle-acl'),
        rules: [
          {
            // Only CloudFront (which adds the secret header) may reach the API.
            name: 'RequireOriginSecret',
            priority: 0,
            action: { block: {} },
            visibilityConfig: vis('RequireOriginSecret'),
            statement: {
              notStatement: {
                statement: {
                  byteMatchStatement: {
                    searchString: originSecret,
                    // L1 types singleHeader as `any`, so the raw CloudFormation casing (Name) is required
                    fieldToMatch: { singleHeader: { Name: 'x-origin-verify' } },
                    textTransformations: [{ priority: 0, type: 'NONE' }],
                    positionalConstraint: 'EXACTLY',
                  },
                },
              },
            },
          },
          {
            // Per-token rate limit (all traffic arrives from CloudFront, so IP limits would be useless).
            name: 'RatePerToken',
            priority: 1,
            action: { block: {} },
            visibilityConfig: vis('RatePerToken'),
            statement: {
              rateBasedStatement: { limit: 300, aggregateKeyType: 'CUSTOM_KEYS', customKeys: [{ header: { name: 'authorization', textTransformations: [{ priority: 0, type: 'NONE' }] } }] },
            },
          },
          {
            name: 'AwsCommon',
            priority: 2,
            overrideAction: { none: {} },
            visibilityConfig: vis('AwsCommon'),
            statement: {
              managedRuleGroupStatement: {
                vendorName: 'AWS',
                name: 'AWSManagedRulesCommonRuleSet',
                ruleActionOverrides: [{ name: 'SizeRestrictions_BODY', actionToUse: { count: {} } }], // cards are ~8 KB; the Lambda enforces its own caps
              },
            },
          },
          {
            name: 'AwsKnownBad',
            priority: 3,
            overrideAction: { none: {} },
            visibilityConfig: vis('AwsKnownBad'),
            statement: { managedRuleGroupStatement: { vendorName: 'AWS', name: 'AWSManagedRulesKnownBadInputsRuleSet' } },
          },
        ],
      });
      new wafv2.CfnWebACLAssociation(this, 'ApiAclAssociation', { resourceArn: api.deploymentStage.stageArn, webAclArn: acl.attrArn });
    }

    // ------------------------------------------------------------------ monitoring: GenerateMac outside the authorizer
    if (enableMonitoring) {
      const alerts = new logs.LogGroup(this, 'SecurityAlerts', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY });
      new events.Rule(this, 'GenerateMacOutsideAuthorizer', {
        description: 'kms:GenerateMac called by anything other than the authorizer role',
        eventPattern: {
          source: ['aws.kms'],
          detailType: ['AWS API Call via CloudTrail'],
          detail: {
            eventSource: ['kms.amazonaws.com'],
            eventName: ['GenerateMac'],
            userIdentity: {
              arn: [{ 'anything-but': { prefix: `arn:aws:sts::${this.account}:assumed-role/${authorizerFn.role!.roleName}/` } }] as unknown as string[],
            },
          },
        },
        targets: [new targets.CloudWatchLogGroup(alerts)],
      });
    }

    // ------------------------------------------------------------------ static site (private bucket + CloudFront OAC)
    const siteBucket = new s3.Bucket(this, 'Site', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: removal,
      autoDeleteObjects: !retain,
    });

    const csp = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      `connect-src 'self' https://api.drand.sh https://drand.cloudflare.com https://cognito-idp.${this.region}.amazonaws.com`,
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "frame-src 'none'",
      "media-src 'none'",
      "manifest-src 'self'",
      'upgrade-insecure-requests',
    ].join('; ');

    const headers = new cloudfront.ResponseHeadersPolicy(this, 'SecurityHeaders', {
      securityHeadersBehavior: {
        contentSecurityPolicy: { override: true, contentSecurityPolicy: csp },
        strictTransportSecurity: { override: true, accessControlMaxAge: cdk.Duration.days(730), includeSubdomains: true, preload: true },
        contentTypeOptions: { override: true },
        frameOptions: { override: true, frameOption: cloudfront.HeadersFrameOption.DENY },
        referrerPolicy: { override: true, referrerPolicy: cloudfront.HeadersReferrerPolicy.NO_REFERRER },
      },
      customHeadersBehavior: {
        customHeaders: [
          { header: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), accelerometer=(), gyroscope=(), magnetometer=(), interest-cohort=()', override: true },
          { header: 'Cross-Origin-Opener-Policy', value: 'same-origin', override: true },
          { header: 'Cross-Origin-Resource-Policy', value: 'same-origin', override: true },
        ],
      },
    });

    // SPA fallback done in a viewer-request function (custom error pages would also rewrite /api errors).
    const spaRewrite = new cloudfront.Function(this, 'SpaRewrite', {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        "function handler(event){var r=event.request;if(r.uri.indexOf('.')===-1){r.uri='/index.html';}return r;}",
      ),
    });

    const distribution = new cloudfront.Distribution(this, 'Cdn', {
      comment: 'FrostCycle',
      defaultRootObject: 'index.html',
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: headers,
        functionAssociations: [{ function: spaRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new origins.RestApiOrigin(api, { customHeaders: { 'x-origin-verify': originSecret } }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: headers,
        },
      },
    });

    new s3deploy.BucketDeployment(this, 'DeploySite', {
      sources: [
        s3deploy.Source.asset(path.join(__dirname, '../site')),
        // Public client settings (no secrets) so the web app can run Cognito SRP sign-in.
        s3deploy.Source.jsonData('config.json', { region: this.region, userPoolId: userPool.userPoolId, userPoolClientId: userClient.userPoolClientId }),
      ],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ['/*'],
    });

    // ------------------------------------------------------------------ outputs
    new cdk.CfnOutput(this, 'SiteUrl', { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, 'ApiBase', { value: `https://${distribution.distributionDomainName}/api` });
    new cdk.CfnOutput(this, 'Region', { value: this.region });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userClient.userPoolClientId });
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName });
    new cdk.CfnOutput(this, 'BlindKeyId', { value: blindKey.keyId });
  }
}
