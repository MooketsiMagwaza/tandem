import React from 'react'
import {Composition, registerRoot} from 'remotion'
import {FPS, LENGTH} from './direction'
import {Film} from './Film'

registerRoot(() => <Composition id="Reveal" component={Film} durationInFrames={LENGTH} fps={FPS} width={1920} height={1080} defaultProps={{sound: false}} />)
