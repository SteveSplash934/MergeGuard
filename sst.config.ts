/// <reference path="./.sst/platform/config.d.ts" />

export default $config({
  app(input) {
    return {
      name: "mergeguard",
      removal: input?.stage === "production" ? "retain" : "remove",
      protect: ["production"].includes(input?.stage ?? ""),
      home: "aws",
      providers: {
        aws: {
          region: (process.env.AWS_REGION as aws.Region) || "us-east-1",
        },
      },
    };
  },
  async run() {
    const stage = $app.stage;
    const alertEmail = process.env.OPERATOR_ALERT_EMAIL;
    const permissionSyncHours = Number(process.env.PERMISSION_SYNC_INTERVAL_HOURS || "6");

    const commonEnv = {
      APP_ENV: stage === "production" ? "production" : stage === "staging" ? "staging" : "local",
      NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET || "",
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL || "http://localhost:3000",
      ENCRYPTION_KEY: process.env.ENCRYPTION_KEY || "",
      DATABASE_URL: process.env.DATABASE_URL || "",
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || "",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
      GITHUB_APP_ID: process.env.GITHUB_APP_ID || "",
      GITHUB_APP_SLUG: process.env.GITHUB_APP_SLUG || "mergeguard",
      GITHUB_APP_PRIVATE_KEY: process.env.GITHUB_APP_PRIVATE_KEY || "",
      GITHUB_APP_CLIENT_ID: process.env.GITHUB_APP_CLIENT_ID || "",
      GITHUB_APP_CLIENT_SECRET: process.env.GITHUB_APP_CLIENT_SECRET || "",
      GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET || "",
      BEDROCK_MODEL_ID: process.env.BEDROCK_MODEL_ID || "global.anthropic.claude-haiku-5-5",
      BEDROCK_FALLBACK_MODEL_ID: process.env.BEDROCK_FALLBACK_MODEL_ID || "",
      PROMPT_SCHEMA_VERSION: process.env.PROMPT_SCHEMA_VERSION || "v1",
      MAX_DIFF_BYTES: process.env.MAX_DIFF_BYTES || "262144",
      MAX_INPUT_TOKENS_PER_PR: process.env.MAX_INPUT_TOKENS_PER_PR || "60000",
      MAX_ANALYSES_PER_REPO_DAY: process.env.MAX_ANALYSES_PER_REPO_DAY || "25",
      MAX_RERUNS_PER_PR: process.env.MAX_RERUNS_PER_PR || "2",
      RERUN_COOLDOWN_MINUTES: process.env.RERUN_COOLDOWN_MINUTES || "15",
      MAX_RERUNS_PER_USER_DAY: process.env.MAX_RERUNS_PER_USER_DAY || "5",
      REPORT_ACTIVE_DAYS: process.env.REPORT_ACTIVE_DAYS || "30",
      REPORT_ARCHIVE_DAYS: process.env.REPORT_ARCHIVE_DAYS || "90",
      REPORT_PURGE_INACTIVE_DAYS: process.env.REPORT_PURGE_INACTIVE_DAYS || "90",
      PERMISSION_SYNC_INTERVAL_HOURS: String(permissionSyncHours),
      AUDIT_LOG_RETENTION_DAYS: process.env.AUDIT_LOG_RETENTION_DAYS || "365",
      RESEND_API_KEY: process.env.RESEND_API_KEY || "",
      RESEND_FROM_EMAIL:
        process.env.RESEND_FROM_EMAIL || "MergeGuard <notifications@mergeguard.dev>",
      OPERATOR_ALERT_EMAIL: alertEmail || "",
    };

    // DynamoDB circuit breaker state (ADR-012)
    const circuitBreakerTable = new sst.aws.Dynamo("CircuitBreakerTable", {
      fields: { pk: "string" },
      primaryIndex: { hashKey: "pk" },
    });

    // Dead-letter queues & primary SQS queues (ADR-005)
    const analysisDlq = new sst.aws.Queue("AnalysisDlq");
    const emailDlq = new sst.aws.Queue("EmailDlq");

    const emailQueue = new sst.aws.Queue("EmailQueue", {
      visibilityTimeout: "60 seconds",
      dlq: {
        queue: emailDlq.arn,
        retry: 4,
      },
    });

    const analysisQueue = new sst.aws.Queue("AnalysisQueue", {
      visibilityTimeout: "180 seconds",
      dlq: {
        queue: analysisDlq.arn,
        retry: 4,
      },
    });

    const workerEnv = {
      ...commonEnv,
      ANALYSIS_QUEUE_URL: analysisQueue.url,
      EMAIL_QUEUE_URL: emailQueue.url,
      CIRCUIT_BREAKER_TABLE_NAME: circuitBreakerTable.name,
    };

    const bedrockPolicy = {
      actions: ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"],
      resources: [
        "arn:aws:bedrock:*::foundation-model/*",
        "arn:aws:bedrock:*:*:inference-profile/*",
      ],
    };

    const cloudWatchMetricPolicy = {
      actions: ["cloudwatch:PutMetricData"],
      resources: ["*"],
    };

    // Analysis Lambda consumer
    analysisQueue.subscribe(
      {
        handler: "src/workers/analyze-pr.handler",
        timeout: "120 seconds",
        memory: "1024 MB",
        link: [circuitBreakerTable, emailQueue],
        environment: workerEnv,
        permissions: [bedrockPolicy, cloudWatchMetricPolicy],
      },
      { batch: { size: 5, partialResponses: true } }
    );

    // Email fan-out Lambda consumer
    emailQueue.subscribe(
      {
        handler: "src/workers/send-email.handler",
        timeout: "60 seconds",
        memory: "512 MB",
        environment: workerEnv,
        permissions: [cloudWatchMetricPolicy],
      },
      { batch: { size: 5, partialResponses: true } }
    );

    // EventBridge scheduled maintenance jobs (ADR-007, ADR-008, ADR-025)
    const retentionCleanupCron = new sst.aws.Cron("RetentionCleanupCron", {
      schedule: "rate(1 day)",
      function: {
        handler: "src/workers/retention-cleanup.handler",
        timeout: "300 seconds",
        memory: "512 MB",
        environment: workerEnv,
        permissions: [cloudWatchMetricPolicy],
      },
    });

    const permissionSyncCron = new sst.aws.Cron("PermissionSyncCron", {
      schedule: `rate(${permissionSyncHours} hours)`,
      function: {
        handler: "src/workers/permission-sync.handler",
        timeout: "300 seconds",
        memory: "512 MB",
        link: [circuitBreakerTable],
        environment: workerEnv,
        permissions: [cloudWatchMetricPolicy],
      },
    });

    // Next.js App Router + Route Handlers via OpenNext (ADR-002)
    const web = new sst.aws.Nextjs("MergeGuardWeb", {
      link: [analysisQueue, emailQueue, circuitBreakerTable],
      environment: workerEnv,
      permissions: [cloudWatchMetricPolicy],
    });

    // SNS Operator Alerts & CloudWatch Alarms (ADR-034)
    const alertTopic = new aws.sns.Topic("OperatorAlertTopic", {
      name: `mergeguard-operator-alerts-${stage}`,
    });

    if (alertEmail) {
      new aws.sns.TopicSubscription("OperatorAlertEmailSub", {
        topic: alertTopic.arn,
        protocol: "email",
        endpoint: alertEmail,
      });
    }

    new aws.cloudwatch.MetricAlarm("AnalysisDlqAlarm", {
      name: `mergeguard-${stage}-analysis-dlq-visible`,
      comparisonOperator: "GreaterThanThreshold",
      evaluationPeriods: 1,
      metricName: "ApproximateNumberOfMessagesVisible",
      namespace: "AWS/SQS",
      period: 60,
      statistic: "Maximum",
      threshold: 0,
      dimensions: { QueueName: analysisDlq.nodes.queue.name },
      alarmActions: [alertTopic.arn],
      treatMissingData: "notBreaching",
    });

    new aws.cloudwatch.MetricAlarm("EmailDlqAlarm", {
      name: `mergeguard-${stage}-email-dlq-visible`,
      comparisonOperator: "GreaterThanThreshold",
      evaluationPeriods: 1,
      metricName: "ApproximateNumberOfMessagesVisible",
      namespace: "AWS/SQS",
      period: 60,
      statistic: "Maximum",
      threshold: 0,
      dimensions: { QueueName: emailDlq.nodes.queue.name },
      alarmActions: [alertTopic.arn],
      treatMissingData: "notBreaching",
    });

    new aws.cloudwatch.MetricAlarm("CircuitBreakerOpenAlarm", {
      name: `mergeguard-${stage}-circuit-breaker-open`,
      comparisonOperator: "GreaterThanThreshold",
      evaluationPeriods: 1,
      metricName: "CircuitBreakerOpen",
      namespace: "MergeGuard",
      period: 60,
      statistic: "Sum",
      threshold: 0,
      dimensions: { Stage: commonEnv.APP_ENV },
      alarmActions: [alertTopic.arn],
      treatMissingData: "notBreaching",
    });

    new aws.cloudwatch.MetricAlarm("WorkerErrorRateAlarm", {
      name: `mergeguard-${stage}-worker-error-rate-5pct`,
      comparisonOperator: "GreaterThanThreshold",
      evaluationPeriods: 1,
      threshold: 5,
      alarmActions: [alertTopic.arn],
      treatMissingData: "notBreaching",
      metricQueries: [
        {
          id: "e1",
          expression: "(errors / MAX([invocations, 1])) * 100",
          label: "WorkerErrorRatePct",
          returnData: true,
        },
        {
          id: "errors",
          metric: {
            namespace: "MergeGuard",
            metricName: "WorkerError",
            period: 900,
            stat: "Sum",
            dimensions: { Stage: commonEnv.APP_ENV },
          },
        },
        {
          id: "invocations",
          metric: {
            namespace: "AWS/Lambda",
            metricName: "Invocations",
            period: 900,
            stat: "Sum",
          },
        },
      ],
    });

    new aws.cloudwatch.MetricAlarm("RetentionJobFailureAlarm", {
      name: `mergeguard-${stage}-retention-job-errors`,
      comparisonOperator: "GreaterThanThreshold",
      evaluationPeriods: 1,
      metricName: "Errors",
      namespace: "AWS/Lambda",
      period: 300,
      statistic: "Sum",
      threshold: 0,
      dimensions: {
        FunctionName: retentionCleanupCron.nodes.function.name,
      },
      alarmActions: [alertTopic.arn],
      treatMissingData: "notBreaching",
    });

    new aws.cloudwatch.MetricAlarm("PermissionSyncJobFailureAlarm", {
      name: `mergeguard-${stage}-permission-sync-errors`,
      comparisonOperator: "GreaterThanThreshold",
      evaluationPeriods: 1,
      metricName: "Errors",
      namespace: "AWS/Lambda",
      period: 300,
      statistic: "Sum",
      threshold: 0,
      dimensions: {
        FunctionName: permissionSyncCron.nodes.function.name,
      },
      alarmActions: [alertTopic.arn],
      treatMissingData: "notBreaching",
    });

    // Secondary PII/secret masking guardrail on account logs (ADR-018)
    new aws.cloudwatch.AccountPolicy("MergeGuardDataProtectionPolicy", {
      policyName: `mergeguard-${stage}-log-masking`,
      policyType: "DATA_PROTECTION_POLICY",
      policyDocument: JSON.stringify({
        Name: `mergeguard-${stage}-data-protection`,
        Version: "2021-06-01",
        Statement: [
          {
            Sid: "mask-pii-and-secrets",
            DataIdentifier: [
              "arn:aws:dataprotection::aws:data-identifier/EmailAddress",
              "arn:aws:dataprotection::aws:data-identifier/OpenSshPrivateKey",
              "arn:aws:dataprotection::aws:data-identifier/AwsSecretKey",
            ],
            Operation: { Deidentify: { MaskConfig: {} } },
          },
        ],
      }),
    });

    return {
      url: web.url,
      analysisQueueUrl: analysisQueue.url,
      emailQueueUrl: emailQueue.url,
      circuitBreakerTable: circuitBreakerTable.name,
      alertTopicArn: alertTopic.arn,
    };
  },
});
