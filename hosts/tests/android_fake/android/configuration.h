/* FAKE android/configuration.h -- sandbox harness only. */
#ifndef FAKE_CONFIGURATION_H
#define FAKE_CONFIGURATION_H
#include <stdint.h>
struct AAssetManager;
struct AConfiguration;
typedef struct AConfiguration AConfiguration;
AConfiguration *AConfiguration_new(void);
void AConfiguration_delete(AConfiguration *);
void AConfiguration_fromAssetManager(AConfiguration *,
                                    struct AAssetManager *);
int32_t AConfiguration_getDensity(AConfiguration *);
#endif
