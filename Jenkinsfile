// Declarative pipeline: check, build, test and deploy the Next.js app to the
// EC2 host that runs Jenkins. Everything runs as the unprivileged `jenkins`
// user: no sudo. Release, health check and rollback logic lives in
// deploy/release.sh so it can be tested outside Jenkins.
//
// Required plugins: Pipeline, Git, GitHub, Timestamper, Workspace Cleanup.

// Run a shell step under bash in strict mode. Ubuntu's /bin/sh is dash, which
// may not support `set -o pipefail`.
def bash(String label, String script) {
    sh label: label, script: "#!/usr/bin/env bash\nset -euo pipefail\n${script}"
}

pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 15, unit: 'MINUTES')
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
        skipDefaultCheckout()   // the Checkout stage below does it explicitly
    }

    triggers {
        githubPush()
    }

    environment {
        APP_ROOT                = '/var/www/nextjs-app'
        HEALTH_URL              = 'http://127.0.0.1:3000/api/health'
        KEEP_RELEASES           = '5'
        NEXT_TELEMETRY_DISABLED = '1'
        CI                      = 'true'
    }

    stages {
        stage('Checkout') {
            steps {
                script {
                    // The commit that triggered this build, from the job's SCM
                    // config (no hard-coded URL).
                    def scmVars = checkout scm
                    env.GIT_COMMIT = scmVars.GIT_COMMIT
                    env.GIT_BRANCH = scmVars.GIT_BRANCH
                }
                echo "Building ${env.GIT_BRANCH} at ${env.GIT_COMMIT}"
            }
        }

        stage('Install') {
            steps { bash('npm ci', 'npm ci --no-audit --no-fund') }
        }

        stage('Lint') {
            steps { bash('ESLint', 'npm run lint') }
        }

        stage('Type-check') {
            steps { bash('TypeScript', 'npx tsc --noEmit') }
        }

        stage('Build') {
            steps { bash('next build', 'npm run build') }
        }

        stage('Test') {
            steps { bash('Vitest', 'npm test') }
        }

        stage('Deploy') {
            when {
                anyOf {
                    branch 'main'                                 // multibranch jobs
                    expression { env.GIT_BRANCH == 'origin/main' } // "Pipeline script from SCM" jobs
                }
            }
            steps {
                echo "Deploying ${env.GIT_COMMIT} to ${env.APP_ROOT}"
                bash('Deploy release', 'deploy/release.sh deploy')
            }
            post {
                failure {
                    echo 'Deploy failed: restoring the previous release if it was switched.'
                    bash('Roll back', 'deploy/release.sh rollback')
                }
            }
        }

        stage('Health check') {
            when {
                anyOf {
                    branch 'main'
                    expression { env.GIT_BRANCH == 'origin/main' }
                }
            }
            steps {
                echo "Polling ${env.HEALTH_URL} for up to ~30 seconds"
                bash('Health check', 'deploy/release.sh health')
            }
            post {
                failure {
                    echo 'Health check failed: restoring the previous release.'
                    bash('Roll back', 'deploy/release.sh rollback')
                }
                success {
                    bash('Prune old releases', 'deploy/release.sh prune')
                }
            }
        }
    }

    post {
        success {
            echo "SUCCESS: all checks passed for ${env.GIT_BRANCH} at ${env.GIT_COMMIT}. On main, this release is live and healthy."
        }
        failure {
            echo 'FAILURE: the pipeline stopped at the failed stage above. Nothing unchecked was deployed; if a new release failed its health check, the previous release was restored.'
        }
        always {
            cleanWs()
        }
    }
}
